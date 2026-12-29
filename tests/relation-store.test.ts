import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { listTaskActivity } from '../src/modules/store/collaboration-store';
import {
  addTaskRelation,
  deleteTaskRelation,
  getTaskRelationsView,
  listTaskChildren,
  setTaskParent,
} from '../src/modules/store/relation-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-editor', name: '编辑', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-viewer', name: '只看', role: 'member' });
  const p1 = createProjectRecord(db, { workspaceId: 'ws-default', name: '项目P1', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  const p2 = createProjectRecord(db, { workspaceId: 'ws-default', name: '项目P2', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  upsertWorkspaceMember(db, { principalId: 'u-secret-owner', name: '秘密拥有者', role: 'member' });

  setProjectMember(db, { projectId: p1.id, principalId: 'u-secret-owner', role: 'viewer' });
  for (const p of [p1, p2]) {
    setProjectMember(db, { projectId: p.id, principalId: 'u-editor', role: 'editor' });
    setProjectMember(db, { projectId: p.id, principalId: 'u-viewer', role: 'viewer' });
  }
  // 秘密项目 pSecret 属于 u-secret-owner 私有，u-demo-1 也不是成员？u-demo-1 创建 project 时默认是 owner — 用 SQL 把 project.owner_id 改掉以隔离测试
  const secretProj = createProjectRecord(db, { workspaceId: 'ws-default', name: '隔离私有', ownerId: 'u-secret-owner', visibility: 'private', actorId: 'u-secret-owner' });
  db.prepare('UPDATE project SET owner_id = ? WHERE id = ?').run('u-secret-owner', secretProj.id);
  db.prepare('DELETE FROM project_member WHERE project_id = ? AND principal_id = ?').run(secretProj.id, 'u-demo-1');

  const mk = (id: string, extra?: Record<string, unknown>) =>
    seedTaskRow(db, { id, title: id, statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: p1.id, workspaceId: 'ws-default', ...extra });

  mk('p-root'); mk('c-1'); mk('c-2'); mk('gc-1');
  mk('p2-task', { projectId: p2.id });
  seedTaskRow(db, { id: 'secret-task', title: 'secret', statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: secretProj.id, workspaceId: 'ws-default' });

  return { db, p1, p2, secretProj };
}

describe('父子关系 parentId 规则', () => {
  it('设置/清除父任务、版本与 activity、权限、自指/跨空间拒绝与不成环', () => {
    const { db, p1 } = setup();
    const set1 = setTaskParent(db, { taskId: 'c-1', actorId: 'u-editor', parentId: 'p-root', expectedVersion: 1 });
    expect(set1.parent_id).toBe('p-root');
    expect(set1.version).toBe(2);

    // activity 记录 parentId 前后值
    const acts = listTaskActivity(db, { taskId: 'c-1', actorId: 'u-editor' });
    const parentAct = acts.find((a) => a.kind === 'task.updated' && (a.payload.after as Record<string, unknown>).parentId === 'p-root');
    expect(parentAct).toBeTruthy();

    // 自指、版本冲突、viewer 不可改
    expect(() => setTaskParent(db, { taskId: 'c-2', actorId: 'u-editor', parentId: 'c-2', expectedVersion: 1 })).toThrow(/parent_self_reference/);
    expect(() => setTaskParent(db, { taskId: 'c-1', actorId: 'u-editor', parentId: null, expectedVersion: 1 })).toThrow(/Version conflict/);
    expect(() => setTaskParent(db, { taskId: 'c-2', actorId: 'u-viewer', parentId: 'p-root', expectedVersion: 1 })).toThrow(/forbidden|Permission/);

    // 跨空间父任务拒绝（同空间跨项目允许）
    upsertWorkspaceMember(db, { principalId: 'u-ws2', workspaceId: 'ws-2', role: 'owner' });
    seedTaskRow(db, { id: 'ws2-task', title: 'ws2', statusId: 'todo', statusCategory: 'todo', priority: 'normal', workspaceId: 'ws-2', projectId: 'proj-ws2-x' });
    // 对 actor 可见但跨 workspace：用 owner 对 ws-2 也不可见，先验证跨空间：把当前 actor 加进 ws-2
    upsertWorkspaceMember(db, { principalId: 'u-demo-1', workspaceId: 'ws-2', role: 'member' });
    seedTaskRow(db, { id: 'ws2-task2', title: 'ws2b', statusId: 'todo', statusCategory: 'todo', priority: 'normal', workspaceId: 'ws-2', projectId: 'proj-ws2-x' });
    db.prepare("INSERT OR IGNORE INTO project (id, workspace_id, name, status, created_at, updated_at) VALUES ('proj-ws2-x', 'ws-2', 'ws2proj', 'active', '2026-01-01', '2026-01-01')").run();
    db.prepare("INSERT OR IGNORE INTO project_member (project_id, principal_id, role, created_at) VALUES ('proj-ws2-x', 'u-demo-1', 'viewer', '2026-01-01')").run();
    expect(() =>
      setTaskParent(db, { taskId: 'c-2', actorId: 'u-demo-1', parentId: 'ws2-task2', expectedVersion: 1 }),
    ).toThrow(/cross_workspace/);

    // 同空间跨项目双方可见允许：p1 的 c-2 设 p2 的任务为父任务
    const cross = setTaskParent(db, { taskId: 'c-2', actorId: 'u-demo-1', parentId: 'p2-task', expectedVersion: 1 });
    expect(cross.parent_id).toBe('p2-task');

    // 不可见私有父任务 -> 404 TaskNotFoundError
    expect(() =>
      setTaskParent(db, { taskId: 'c-2', actorId: 'u-demo-1', parentId: 'secret-task', expectedVersion: cross.version }),
    ).toThrow(/Task not found/);

    // 不成环：c-1.parent = p-root，gc-1.parent = c-1 -> 设 p-root.parent = gc-1 拒绝
    setTaskParent(db, { taskId: 'c-1', actorId: 'u-editor', parentId: 'p-root', expectedVersion: 2 });
    setTaskParent(db, { taskId: 'gc-1', actorId: 'u-editor', parentId: 'c-1', expectedVersion: 1 });
    expect(() =>
      setTaskParent(db, { taskId: 'p-root', actorId: 'u-editor', parentId: 'gc-1', expectedVersion: 1 }),
    ).toThrow(/parent_cycle_detected/);

    // 清除父任务
    const cleared = setTaskParent(db, { taskId: 'c-1', actorId: 'u-editor', parentId: null, expectedVersion: 3 });
    expect(cleared.parent_id).toBeNull();
    void p1;
  });

  it('直接子任务列表与汇总只含直接子级且按可见性过滤', () => {
    const { db } = setup();
    setTaskParent(db, { taskId: 'c-1', actorId: 'u-editor', parentId: 'p-root', expectedVersion: 1 });
    setTaskParent(db, { taskId: 'c-2', actorId: 'u-editor', parentId: 'p-root', expectedVersion: 1 });
    setTaskParent(db, { taskId: 'gc-1', actorId: 'u-editor', parentId: 'c-1', expectedVersion: 1 }); // 孙级不算直接子任务
    db.prepare("UPDATE task SET status_category = 'done', status_id = 'done' WHERE id = 'c-1'").run();

    const res = listTaskChildren(db, { taskId: 'p-root', actorId: 'u-viewer' });
    expect(res.items.map((x) => x.id).sort()).toEqual(['c-1', 'c-2']);
    expect(res.summary).toEqual({ totalCount: 2, doneCount: 1, completionRate: 0.5 });
  });
});

describe('依赖与关联关系防环、幂等与权限投影', () => {
  it('depends_on 不成环、自依赖拒绝、幂等添加、跨空间拒绝、不可见目标 404', () => {
    const { db } = setup();
    const a = addTaskRelation(db, { taskId: 'p-root', actorId: 'u-editor', targetTaskId: 'c-1', type: 'depends_on' });
    expect(a.created).toBe(true);
    expect(a.relation.sourceTaskId).toBe('p-root');
    expect(a.relation.targetTaskId).toBe('c-1');

    // 重复添加幂等
    const dup = addTaskRelation(db, { taskId: 'p-root', actorId: 'u-editor', targetTaskId: 'c-1', type: 'depends_on' });
    expect(dup.created).toBe(false);
    expect(dup.relation.id).toBe(a.relation.id);

    // 自依赖 400
    expect(() => addTaskRelation(db, { taskId: 'p-root', actorId: 'u-editor', targetTaskId: 'p-root' })).toThrow(/relation_self_reference/);
    // 非法 type 400
    expect(() => addTaskRelation(db, { taskId: 'p-root', actorId: 'u-editor', targetTaskId: 'c-1', type: 'blocks' as never })).toThrow(/invalid_relation_type/);

    // c-1 depends_on p-root 形成 2 节点环 -> 422 dependency_cycle_detected
    expect(() => addTaskRelation(db, { taskId: 'c-1', actorId: 'u-editor', targetTaskId: 'p-root', type: 'depends_on' })).toThrow(/dependency_cycle_detected/);
    // 3 节点长环：c-1 depends_on gc-1，再让 gc-1 depends_on p-root（p-root -> c-1 -> gc-1 -> p-root）
    addTaskRelation(db, { taskId: 'c-1', actorId: 'u-editor', targetTaskId: 'gc-1', type: 'depends_on' });
    expect(() =>
      addTaskRelation(db, { taskId: 'gc-1', actorId: 'u-editor', targetTaskId: 'p-root', type: 'depends_on' }),
    ).toThrow(/dependency_cycle_detected/);

    // relates_to 允许双向不成环限制
    addTaskRelation(db, { taskId: 'p-root', actorId: 'u-editor', targetTaskId: 'c-1', type: 'relates_to' });
    addTaskRelation(db, { taskId: 'c-1', actorId: 'u-editor', targetTaskId: 'p-root', type: 'relates_to' });

    // 不可见目标 404（不泄露秘密任务存在性）
    expect(() => addTaskRelation(db, { taskId: 'p-root', actorId: 'u-demo-1', targetTaskId: 'secret-task' })).toThrow(/Task not found/);
    // 无编辑权 viewer 不可添加
    expect(() => addTaskRelation(db, { taskId: 'p-root', actorId: 'u-viewer', targetTaskId: 'c-2' })).toThrow(/forbidden|Permission/);
  });

  it('关系视图聚合未满足前置数、不可见前置不泄露详情且标 hasHiddenDependencies，删除关系校验版本与权限', () => {
    const { db } = setup();
    // p-root depends_on c-1（c-1 初始 todo 未完成）和 secret-task（由有权限者 u-secret-owner 建立？建立需 source 对建立者可见——用系统 SQL 直接插一条 secret 边测试读侧隐藏过滤）
    addTaskRelation(db, { taskId: 'p-root', actorId: 'u-demo-1', targetTaskId: 'c-1', type: 'depends_on' });
    const now = new Date().toISOString();
    db.prepare("INSERT INTO relation (id, workspace_id, source_task_id, target_task_id, type, created_by, created_at) VALUES ('rel-hidden-1', 'ws-default', 'p-root', 'secret-task', 'depends_on', 'u-demo-1', ?)").run(now);

    // u-demo-1 可见所有边 -> 2 个前置未完成
    const fullView = getTaskRelationsView(db, { taskId: 'p-root', actorId: 'u-secret-owner' });
    expect(fullView.dependencies).toHaveLength(2);
    expect(fullView.unmetDependencyCount).toBe(2);
    expect(fullView.dependencyBlocked).toBe(true);

    // u-editor 只能读 p1（看不到秘密项目 secret-task）-> dependencies 只返回 1 个且不含 secret-task，hasHiddenDependencies=true
    const limitedView = getTaskRelationsView(db, { taskId: 'p-root', actorId: 'u-editor' });
    expect(limitedView.dependencies).toHaveLength(1);
    expect(limitedView.dependencies.some((d) => d.taskId === 'secret-task')).toBe(false);
    expect(limitedView.hasHiddenDependencies).toBe(true);
    expect(limitedView.unmetDependencyCount).toBe(1);

    // 完成 c-1 -> unmet 变 0，但 hasHiddenDependencies 仍提示
    db.prepare("UPDATE task SET status_category = 'done' WHERE id = 'c-1'").run();
    const afterDone = getTaskRelationsView(db, { taskId: 'p-root', actorId: 'u-editor' });
    expect(afterDone.unmetDependencyCount).toBe(0);
    expect(afterDone.dependencyBlocked).toBe(false);

    // c-1 的 dependents（被谁依赖）包含 p-root
    const depOfC1 = getTaskRelationsView(db, { taskId: 'c-1', actorId: 'u-editor' });
    expect(depOfC1.dependents.some((d) => d.taskId === 'p-root')).toBe(true);

    // 删除关系：错版本 409、正常删除 200 语义、再删 404 RelationNotFoundError
    const relId = limitedView.dependencies[0]!.relationId;
    expect(() => deleteTaskRelation(db, { taskId: 'p-root', relationId: relId, actorId: 'u-editor', expectedVersion: 99 })).toThrow(/Version conflict/);
    expect(() => deleteTaskRelation(db, { taskId: 'p-root', relationId: relId, actorId: 'u-viewer', expectedVersion: 1 })).toThrow(/forbidden|Permission/);
    deleteTaskRelation(db, { taskId: 'p-root', relationId: relId, actorId: 'u-editor', expectedVersion: 1 });
    expect(() => deleteTaskRelation(db, { taskId: 'p-root', relationId: relId, actorId: 'u-editor', expectedVersion: 1 })).toThrow(/Relation not found/);
  });
});
