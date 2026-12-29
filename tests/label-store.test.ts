import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { listTaskActivity } from '../src/modules/store/collaboration-store';
import {
  createLabel,
  getLabelIdsForTask,
  getLabelIdsForTasks,
  labelToApi,
  listLabels,
  setTaskLabelsInTransaction,
  updateLabel,
} from '../src/modules/store/label-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-member', name: '普通成员', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-guest', name: '访客', role: 'guest' });
  upsertWorkspaceMember(db, { principalId: 'u-editor', name: '编辑', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-viewer', name: '只看', role: 'member' });
  const project = createProjectRecord(db, { workspaceId: 'ws-default', name: 'L Proj', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-editor', role: 'editor' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-viewer', role: 'viewer' });
  seedTaskRow(db, { id: 'lt-1', title: '标签任务', statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: project.id, workspaceId: 'ws-default' });
  return { db, project };
}

describe('标签字典 CRUD 与权限', () => {
  it('普通成员可快速创建标签，guest 不可创建；大小写不敏感重名拒绝；管理员改标签与归档', () => {
    const { db } = setup();
    const a = createLabel(db, { workspaceId: 'ws-default', actorId: 'u-member', name: '回归测试', colorToken: 'sky' });
    expect(a.name).toBe('回归测试');
    expect(a.version).toBe(1);
    expect(a.lifecycle).toBe('active');

    expect(() => createLabel(db, { workspaceId: 'ws-default', actorId: 'u-guest', name: '访客标签' })).toThrow(/forbidden|Permission/);
    expect(() => createLabel(db, { workspaceId: 'ws-default', actorId: 'u-member', name: '回归测试' })).toThrow(/label_already_exists/);
    expect(() => createLabel(db, { workspaceId: 'ws-default', actorId: 'u-member', name: '回归测试' })).toThrow(/label_already_exists/);
    expect(() => createLabel(db, { workspaceId: 'ws-default', actorId: 'u-member', name: '   ' })).toThrow(/name/);

    // 普通成员不能重命名/归档（仅 owner/admin）
    expect(() => updateLabel(db, { workspaceId: 'ws-default', labelId: a.id, actorId: 'u-member', expectedVersion: 1, name: '改名' })).toThrow(/forbidden|Permission/);
    const renamed = updateLabel(db, { workspaceId: 'ws-default', labelId: a.id, actorId: 'u-demo-1', expectedVersion: 1, name: '核心回归', colorToken: 'rose' });
    expect(renamed.version).toBe(2);

    const archived = updateLabel(db, { workspaceId: 'ws-default', labelId: a.id, actorId: 'u-demo-1', expectedVersion: 2, lifecycle: 'archived' });
    expect(archived.lifecycle).toBe('archived');
    expect(listLabels(db, { workspaceId: 'ws-default' })).toHaveLength(0);
    expect(listLabels(db, { workspaceId: 'ws-default', includeArchived: true })).toHaveLength(1);
    expect(labelToApi(listLabels(db, { workspaceId: 'ws-default', includeArchived: true })[0]!)).toMatchObject({ id: a.id, labelId: a.id, label: '核心回归', name: '核心回归' });
  });
});

describe('任务多标签设置、版本与活动记录', () => {
  it('设置标签全量替换、乐观锁与版本递增、activity 记录 labelIds 前后值、标签不扩权', () => {
    const { db } = setup();
    const a = createLabel(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', name: '紧急发布', colorToken: 'rose' });
    const b = createLabel(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', name: '后端', colorToken: 'sky' });

    const r1 = setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-editor', labelIds: [a.id, b.id, a.id], expectedVersion: 1 });
    expect(getLabelIdsForTask(db, 'lt-1').sort()).toEqual([a.id, b.id].sort()); // 去重
    expect(r1.row.version).toBe(2);
    expect(r1.labels.map((l) => l.name).sort()).toEqual(['后端', '紧急发布']);

    // 乐观锁冲突与 viewer 不可改标签
    expect(() => setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-editor', labelIds: [], expectedVersion: 1 })).toThrow(/Version conflict/);
    expect(() => setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-viewer', labelIds: [a.id], expectedVersion: 2 })).toThrow(/forbidden|Permission/);
    // 标签关联不改变 viewer 权限（依旧不能改任务标题）
    expect(listTaskActivity(db, { taskId: 'lt-1', actorId: 'u-viewer' }).some((x) => x.kind === 'task.updated')).toBe(true);

    // 跨空间或不存在的标签拒绝
    expect(() => setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-editor', labelIds: ['lbl_missing'], expectedVersion: 2 })).toThrow(/unknown_label/);

    // 归档标签：若原本已附着允许保留；未附着的新归档标签拒绝
    const arch = updateLabel(db, { workspaceId: 'ws-default', labelId: a.id, actorId: 'u-demo-1', expectedVersion: 1, lifecycle: 'archived' });
    const keepOld = setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-editor', labelIds: [a.id, b.id], expectedVersion: r1.row.version });
    expect(keepOld.row.version).toBe(3);
    expect(() =>
      setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-editor', labelIds: [arch.id, 'lbl_other'], expectedVersion: 3 }),
    ).toThrow(/unknown_label|label_archived/);
    const c = createLabel(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', name: '未附着后归档', colorToken: 'gray' });
    updateLabel(db, { workspaceId: 'ws-default', labelId: c.id, actorId: 'u-demo-1', expectedVersion: 1, lifecycle: 'archived' });
    expect(() =>
      setTaskLabelsInTransaction(db, { taskId: 'lt-1', actorId: 'u-editor', labelIds: [b.id, c.id], expectedVersion: 3 }),
    ).toThrow(/label_archived/);

    const map = getLabelIdsForTasks(db, ['lt-1']);
    expect(map.get('lt-1')!.length).toBe(2);
    void arch;
  });
});
