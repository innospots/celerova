import { afterEach, describe, expect, it } from 'vitest';

import type { TaskDatabase } from '../src/modules/store/sqlite-store';
import { openTaskDatabase, seedTaskRow } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createTaskHandlers } from '../src/modules/server/task-handlers';
import { createFieldDefinition } from '../src/modules/store/field-store';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from '../src/modules/server/presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from '../src/modules/server/query-fields';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function makeDb(): TaskDatabase {
  const db = openTaskDatabase(':memory:');
  createFieldDefinition(db, {
    workspaceId: 'ws-default', actorId: 'u-demo-1', fieldId: 'riskLevel', label: '风险等级', valueType: 'text',
  });
  openDbs.push(db);
  return db;
}

function makeHandlers(db: TaskDatabase, actorId = 'u-demo-1', workspaceId = 'ws-default') {
  return createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    schemesByType: PRESET_SCHEMES_BY_TYPE,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
    actor: { actorId, workspaceId },
  });
}

interface TaskBody {
  task: Record<string, unknown>;
  idempotentReplay?: boolean;
  rowCount?: number;
  totals?: { estimate: number | null };
  rows?: Array<Record<string, unknown>>;
}
const tb = (body: unknown) => body as TaskBody;

describe('任务 CRUD 命令与默认字段', () => {
  it('仅标题创建成功：服务端推导初始状态与类别、默认优先级、编码、版本与审计/outbox；幂等键防重复', () => {
    const db = makeDb();
    const h = makeHandlers(db);

    const created = h.handleCreateTask({ title: '  只有标题  ', projectId: 'proj-default', idempotencyKey: 'req-1', data: { riskLevel: 'high' } });
    expect(created.status).toBe(201);
    const task = tb(created.body).task;
    expect(task.title).toBe('只有标题');
    expect(task.workspaceId).toBe('ws-default');
    expect(task.projectId).toBe('proj-default');
    expect(task.typeId).toBe('Task');
    expect(task.priority).toBe('normal');
    expect(task.statusId).toBe('todo');
    expect(task.statusCategory).toBe('todo');
    expect(task.version).toBe(1);
    expect(task.createdBy).toBe('u-demo-1');
    expect(typeof task.code).toBe('string');
    expect(task.assigneeId).toBeNull();
    expect(task.executorId).toBeNull();

    const replay = h.handleCreateTask({ title: '  只有标题  ', projectId: 'proj-default', idempotencyKey: 'req-1', data: { riskLevel: 'high' } });
    expect(replay.status).toBe(200);
    expect(tb(replay.body).idempotentReplay).toBe(true);
    expect(tb(replay.body).task.id).toBe(task.id);

    const conflict = h.handleCreateTask({ title: '不同标题', projectId: 'proj-default', idempotencyKey: 'req-1' });
    expect(conflict.status).toBe(409);

    const count = (db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c;
    expect(count).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM activity WHERE task_id = ? AND kind = 'task.created'").get(task.id) as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM outbox WHERE topic = 'task.created'").get() as { c: number }).c).toBe(1);
    expect((db.prepare("SELECT COUNT(*) AS c FROM audit_event WHERE resource_id = ? AND action = 'task.created'").get(task.id) as { c: number }).c).toBe(1);
    expect(db.prepare("SELECT value_text FROM task_field_value_index WHERE task_id = ? AND field_id = 'riskLevel'").get(task.id)).toEqual({ value_text: 'high' });

    expect(h.handleCreateTask({ title: '   ' }).status).toBe(400);
    expect(h.handleCreateTask(null).status).toBe(400);
    expect(h.handleCreateTask({ title: 'X', typeId: 'NotAType' }).status).toBe(400);
  });

  it('状态迁移按任务自身 typeId 选择状态方案；reschedule 与 update 使用乐观锁且 createdBy 不可变', () => {
    const db = makeDb();
    const h = makeHandlers(db);
    const bug = tb(h.handleCreateTask({ title: 'Login bug', typeId: 'bug' }).body).task;

    expect(h.handleCommand({ type: 'task.move', itemId: bug.id, targetColumnKey: 'active', expectedVersion: 1 }).status).toBe(200);
    // Bug 方案允许 active -> done，而 scheme-task 不允许
    const doneRes = h.handleCommand({ type: 'task.move', itemId: bug.id, targetColumnKey: 'done', expectedVersion: 2 });
    expect(doneRes.status).toBe(200);
    const afterDone = tb(h.handleGetTask(String(bug.id)).body).task;
    expect(afterDone.statusCategory).toBe('done');
    expect(typeof afterDone.completedAt).toBe('string');

    const resched = h.handleCommand({ type: 'task.reschedule', itemId: bug.id, start: '2026-12-29', end: '2026-12-31', expectedVersion: afterDone.version });
    expect(resched.status).toBe(200);
    expect(tb(h.handleGetTask(String(bug.id)).body).task.dueDate).toBe('2026-12-31');
    expect(tb(h.handleGetTask(String(bug.id)).body).task.startDate).toBe('2026-12-29');

    const conflict = h.handleCommand({ type: 'task.reschedule', itemId: bug.id, start: '2026-12-30', end: '2026-12-31', expectedVersion: afterDone.version });
    expect(conflict.status).toBe(409);

    const updated = h.handleUpdateTask(String(bug.id), {
      expectedVersion: Number(afterDone.version) + 1,
      patch: {
        title: 'Login bug fixed', priority: 'none', assigneeId: 'u-demo-1', ownerId: 'u-demo-1', estimate: 5,
        description: 'desc', createdBy: 'evil-override',
        data: { riskLevel: 'low', statusId: 'spoofed-status', createdBy: 'evil' },
      },
    });
    expect(updated.status).toBe(200);
    const updatedTask = tb(updated.body).task;
    expect(updatedTask.priority).toBe('none');
    expect(updatedTask.assigneeId).toBe('u-demo-1');
    expect(updatedTask.executorId).toBe('u-demo-1');
    expect(updatedTask.createdBy).toBe('u-demo-1');
    expect(updatedTask.statusId).toBe('done');
    expect(updatedTask.riskLevel).toBe('low');
    expect(updatedTask.version).toBe(Number(afterDone.version) + 2);

    const stale = h.handleUpdateTask(String(bug.id), { expectedVersion: 1, patch: { title: 'stale' } });
    expect(stale.status).toBe(409);
    expect(h.handleUpdateTask(String(bug.id), { patch: { title: 'no version' } }).status).toBe(400);
    expect(h.handleUpdateTask(String(bug.id), { expectedVersion: updatedTask.version as number, patch: { priority: 'bad-priority' } }).status).toBe(400);
  });

  it('软归档后从默认查询移除并禁止继续编辑', () => {
    const db = makeDb();
    const h = makeHandlers(db);
    const task = tb(h.handleCreateTask({ title: 'Archive me' }).body).task;
    const archived = h.handleArchiveTask(String(task.id), { expectedVersion: 1 });
    expect(archived.status).toBe(200);
    expect((h.handleQuery({ limit: 50 }).body as { rowCount: number }).rowCount).toBe(0);
    expect(h.handleGetTask(String(task.id)).status).toBe(404);
    expect(h.handleUpdateTask(String(task.id), { expectedVersion: 2, patch: { title: 'Nope' } }).status).toBe(404);
  });
});

describe('任务查询与命令的空间/项目/角色隔离', () => {
  it('私有项目查询、详情、统计与命令均隔离；Viewer 可读不可写；空间管理员不隐式可见；跨空间不可见', () => {
    const db = makeDb();
    upsertWorkspaceMember(db, { principalId: 'u-owner2', role: 'member' });
    upsertWorkspaceMember(db, { principalId: 'u-space-admin', role: 'admin' });
    upsertWorkspaceMember(db, { principalId: 'u-viewer', role: 'member' });
    upsertWorkspaceMember(db, { principalId: 'u-editor', role: 'member' });
    upsertWorkspaceMember(db, { principalId: 'u-outsider', role: 'member' });

    const proj2 = createProjectRecord(db, { workspaceId: 'ws-default', name: 'Secret B', ownerId: 'u-owner2', visibility: 'private', actorId: 'u-owner2' });
    setProjectMember(db, { projectId: proj2.id, principalId: 'u-viewer', role: 'viewer' });
    setProjectMember(db, { projectId: proj2.id, principalId: 'u-editor', role: 'editor' });

    const hOwner = makeHandlers(db, 'u-owner2');
    const secret = tb(hOwner.handleCreateTask({ title: 'Secret task', projectId: proj2.id, estimate: 100 }).body).task;
    const publicProj = createProjectRecord(db, { workspaceId: 'ws-default', name: 'OpenProj', ownerId: 'u-owner2', visibility: 'public', actorId: 'u-owner2' });
    tb(hOwner.handleCreateTask({ title: 'Public task', projectId: publicProj.id, estimate: 10 }).body).task;
    tb(makeHandlers(db).handleCreateTask({ title: 'Default project task' }).body).task;

    // 不同 workspace 的任务不可通过当前 workspace 查询或裸 ID 访问
    upsertWorkspaceMember(db, { principalId: 'u-ws2', workspaceId: 'ws-2', role: 'owner' });
    const ws2Proj = createProjectRecord(db, { workspaceId: 'ws-2', name: 'Other WS', actorId: 'u-ws2' });
    seedTaskRow(db, {
      id: 'task-ws2', title: 'Other tenant secret', statusId: 'todo', statusCategory: 'todo',
      priority: 'high', workspaceId: 'ws-2', projectId: ws2Proj.id, typeId: 'Task', code: 'WS2-1',
    });

    const outsiderView = makeHandlers(db, 'u-outsider');
    const outsiderRaw = outsiderView.handleQuery({ limit: 100 });
    expect(outsiderRaw).toMatchObject({ status: 200 });
    const outsiderQuery = tb(outsiderRaw.body).rows!;
    expect(outsiderQuery.map((r) => r.id)).not.toContain(secret.id);
    expect(outsiderQuery.map((r) => r.id)).not.toContain('task-ws2');
    expect(tb(outsiderRaw.body).rowCount).toBe(1); // 只能看到公开项目里的 1 条
    expect(tb(outsiderRaw.body).totals!.estimate).toBe(10);
    expect(outsiderView.handleGetTask(String(secret.id)).status).toBe(404);
    expect(outsiderView.handleGetTask('task-ws2').status).toBe(404);
    expect(outsiderView.handleUpdateTask(String(secret.id), { expectedVersion: 1, patch: { title: 'hack' } }).status).toBe(404);

    // 空间 admin 不是私有项目成员时不可见
    expect(tb(makeHandlers(db, 'u-space-admin').handleQuery({ limit: 100 }).body).rows!.some((r) => r.id === secret.id)).toBe(false);

    // Viewer 可读项目内任务但不能创建/修改/移动
    const viewer = makeHandlers(db, 'u-viewer');
    expect(tb(viewer.handleQuery({ limit: 100 }).body).rows!.some((r) => r.id === secret.id)).toBe(true);
    expect(viewer.handleCreateTask({ title: 'Viewer create', projectId: proj2.id }).status).toBe(403);
    expect(viewer.handleUpdateTask(String(secret.id), { expectedVersion: 1, patch: { title: 'viewer edit' } }).status).toBe(403);
    expect(viewer.handleCommand({ type: 'task.move', itemId: secret.id, targetColumnKey: 'active', expectedVersion: 1 }).status).toBe(403);

    // Editor 可以创建和修改
    const editor = makeHandlers(db, 'u-editor');
    expect(editor.handleCreateTask({ title: 'Editor task', projectId: proj2.id }).status).toBe(201);
    expect(editor.handleUpdateTask(String(secret.id), { expectedVersion: 1, patch: { title: 'Editor renamed' } }).status).toBe(200);

    // 不存在/被禁用的 principal -> 401
    expect(makeHandlers(db, 'ghost-user').handleQuery({}).status).toBe(401);
  });
});
