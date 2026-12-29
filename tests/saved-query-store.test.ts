import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createFieldDefinition, updateFieldDefinition } from '../src/modules/store/field-store';
import { createLabel, updateLabel } from '../src/modules/store/label-store';
import {
  createSavedQuery,
  deleteSavedQuery,
  evaluateSavedQueryHealth,
  getVisibleSavedQuery,
  listSavedQueries,
  serializeSavedQuery,
  updateSavedQuery,
} from '../src/modules/store/saved-query-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-a', name: '用户A', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-b', name: '用户B', role: 'member' });
  setProjectMember(db, { projectId: 'proj-default', principalId: 'u-a', role: 'editor' });
  // u-b 故意不加为默认私有项目成员（测试项目范围权限隔离）
  return { db };
}

describe('SavedQuery 可见性、共享与编辑权限', () => {
  it('personal 对他人完全不可见（404 语义）；team 同空间成员可读可执行但非 owner 不能改删', () => {
    const { db } = setup();
    const personal = createSavedQuery(db, {
      workspaceId: 'ws-default', actorId: 'u-a', name: 'A的私有筛选',
      filter: { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' },
    });
    const team = createSavedQuery(db, {
      workspaceId: 'ws-default', actorId: 'u-a', name: '团队高优', share: 'team',
      filter: { kind: 'cond', fieldId: 'ownerId', op: 'eq', value: 'currentUser' }, projectIds: ['proj-default'],
    });

    expect(getVisibleSavedQuery(db, 'ws-default', personal.id, 'u-b')).toBeNull();
    expect(getVisibleSavedQuery(db, 'ws-default', team.id, 'u-b')).not.toBeNull();
    // u-b 是 active workspace 成员可看 team 查询列表，但列表不含 A 的 personal
    const bList = listSavedQueries(db, { workspaceId: 'ws-default', actorId: 'u-b' });
    expect(bList.map((q) => q.id)).toEqual([team.id]);
    expect(serializeSavedQuery(db, bList[0]!, 'u-b').canEdit).toBe(false);

    // 非 owner 修改 team 查询 403 语义
    expect(() =>
      updateSavedQuery(db, { workspaceId: 'ws-default', id: team.id, actorId: 'u-b', expectedVersion: 1, name: '篡改团队名' }),
    ).toThrow(/forbidden|Permission/);
    expect(() => deleteSavedQuery(db, { workspaceId: 'ws-default', id: team.id, actorId: 'u-b', expectedVersion: 1 })).toThrow(/forbidden|Permission/);

    // owner 正常修改与版本冲突
    const upd = updateSavedQuery(db, { workspaceId: 'ws-default', id: team.id, actorId: 'u-a', expectedVersion: 1, name: '团队高优2' });
    expect(upd.version).toBe(2);
    expect(() => updateSavedQuery(db, { workspaceId: 'ws-default', id: team.id, actorId: 'u-a', expectedVersion: 1, name: '旧' })).toThrow(/Version conflict/);
    // 重名 400
    createSavedQuery(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '另一个名字' });
    expect(() => createSavedQuery(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '团队高优2' })).toThrow(/saved_query_already_exists/);

    deleteSavedQuery(db, { workspaceId: 'ws-default', id: personal.id, actorId: 'u-a', expectedVersion: 1 });
    expect(getVisibleSavedQuery(db, 'ws-default', personal.id, 'u-a')).toBeNull();
  });

  it('非法 AST / 非法运算符 / OR label 保存时直接拒绝（400 validation），不写入坏查询', () => {
    const { db } = setup();
    expect(() =>
      createSavedQuery(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '坏1', filter: { kind: 'cond', fieldId: 'nonexistentField', op: 'eq', value: 1 } as never }),
    ).toThrow(/invalid_saved_query/);
    expect(() =>
      createSavedQuery(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '坏2', filter: { kind: 'cond', fieldId: 'labelIds', op: 'contains', value: ['x'] } as never }),
    ).toThrow(/invalid_saved_query/);
    expect(() =>
      createSavedQuery(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '坏3', share: 'everyone' as never }),
    ).toThrow(/share/);
    expect(listSavedQueries(db, { workspaceId: 'ws-default', actorId: 'u-a' })).toHaveLength(0);
  });
});

describe('SavedQuery 健康度检测（字段/枚举/标签/项目失效禁止静默忽略）', () => {
  it('保存时枚举有效；枚举停用后 health.valid=false 并给出 issues；标签归档同样检出', () => {
    const { db } = setup();
    createFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-a', fieldId: 'fld_stage', label: '阶段', valueType: 'enum',
      options: [{ value: 'alpha', label: 'Alpha' }, { value: 'beta', label: 'Beta' }],
      capabilities: { filter: true, sort: true, group: true },
    });
    const lbl = createLabel(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '阶段标签', colorToken: 'sky' });

    const q = createSavedQuery(db, {
      workspaceId: 'ws-default', actorId: 'u-a', name: 'Alpha与标签筛选',
      filter: {
        kind: 'group', op: 'and', children: [
          { kind: 'cond', fieldId: 'fld_stage', op: 'eq', value: 'alpha' },
          { kind: 'cond', fieldId: 'labelIds', op: 'eq', value: lbl.id },
        ],
      },
    });
    expect(evaluateSavedQueryHealth(db, q)).toEqual({ valid: true, issues: [] });

    // 停用枚举值 alpha
    updateFieldDefinition(db, {
      workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_stage',
      options: [{ value: 'alpha', label: 'Alpha', active: false }],
    });
    const h1 = evaluateSavedQueryHealth(db, q);
    expect(h1.valid).toBe(false);
    expect(h1.issues.some((i) => i.startsWith('inactive-option:fld_stage:alpha'))).toBe(true);

    // 归档标签也检出
    updateLabel(db, { workspaceId: 'ws-default', labelId: lbl.id, actorId: 'u-demo-1', expectedVersion: 1, lifecycle: 'archived' });
    const h2 = evaluateSavedQueryHealth(db, q);
    expect(h2.issues.some((i) => i.startsWith('archived-label:'))).toBe(true);

    // 归档字段本身 -> unknown-field 检出
    updateFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'fld_stage', lifecycle: 'archived' });
    const h3 = evaluateSavedQueryHealth(db, q);
    expect(h3.issues.some((i) => i.startsWith('unknown-field:fld_stage'))).toBe(true);
  });

  it('scope 项目失效（不存在或归档）标记 health invalid', () => {
    const { db } = setup();
    const q = createSavedQuery(db, { workspaceId: 'ws-default', actorId: 'u-a', name: '项目范围', projectIds: ['proj-not-exist'] });
    const h = evaluateSavedQueryHealth(db, q);
    expect(h.valid).toBe(false);
    expect(h.issues.some((i) => i.includes('proj-not-exist'))).toBe(true);
  });
});
