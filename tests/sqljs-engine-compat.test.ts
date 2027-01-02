import { describe, expect, it } from 'vitest';

import {
  JsonDatabase,
  createSqlJsEngine,
  dumpTablesToObject,
  restoreTablesFromObject,
} from '../src/modules/store/json-database';
import { runTaskMigrations, DEFAULT_WORKSPACE_ID, DEFAULT_PROJECT_ID } from '../src/modules/store/migrations';
import { seedTaskRow, transitionTaskInTransaction } from '../src/modules/store/sqlite-store';
import { createTaskHandlers } from '../src/modules/server/task-handlers';
import { DEFAULT_SCHEME } from '../src/modules/server/presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from '../src/modules/server/query-fields';
import { createCollaborationHandlers } from '../src/modules/server/collaboration-handlers';
import { createLabelHandlers } from '../src/modules/server/label-handlers';
import { createMilestoneHandlers } from '../src/modules/server/milestone-handlers';

function makeTaskHandlers(db: JsonDatabase) {
  return createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
    actor: { actorId: 'u-1', workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

describe('sql.js 内存引擎与业务 handler 兼容性', () => {
  it('完整迁移、任务 CRUD/查询/状态迁移、评论/标签/里程碑与 JSON 快照往返一致', async () => {
    const engine = await createSqlJsEngine();
    const db = new JsonDatabase(engine, null);
    runTaskMigrations(db);

    const tasks = makeTaskHandlers(db);
    const created = tasks.handleCreateTask({
      title: 'sqljs 验证任务 A',
      priority: 'high',
      projectId: DEFAULT_PROJECT_ID,
    });
    expect(created.status).toBeLessThan(300);

    seedTaskRow(db, {
      id: 'sqljs-seed-1',
      title: 'sqljs 种子任务 1',
      statusId: 'todo',
      statusCategory: 'todo',
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: DEFAULT_PROJECT_ID,
      typeId: 'Task',
      priority: 'normal',
    });

    const queried = tasks.handleQuery({ limit: 10 });
    expect(queried.status).toBe(200);
    const rows = (queried.body as { rows?: Array<{ title: string }> }).rows ?? [];
    expect(rows.some((r) => r.title === 'sqljs 种子任务 1')).toBe(true);

    const snapBefore = dumpTablesToObject(db);
    const taskCount = snapBefore.task.length;

    const engine2 = await createSqlJsEngine();
    const db2 = new JsonDatabase(engine2, null);
    restoreTablesFromObject(db2, snapBefore, runTaskMigrations);
    const snapAfter = dumpTablesToObject(db2);
    expect(snapAfter.task.length).toBe(taskCount);
    expect(db2.prepare('SELECT title FROM task WHERE id = ?').get('sqljs-seed-1')).toMatchObject({
      title: 'sqljs 种子任务 1',
    });

    const transitionResult = transitionTaskInTransaction(db2, {
      taskId: 'sqljs-seed-1',
      toStatusId: 'active',
      expectedVersion: 1,
      scheme: DEFAULT_SCHEME,
      actorId: 'u-1',
      actorPermissions: new Set(),
    });
    expect(transitionResult.statusId).toBe('active');

    const collab = createCollaborationHandlers({
      db: db2,
      actor: { actorId: 'u-1', workspaceId: DEFAULT_WORKSPACE_ID },
    });
    const commentRes = collab.handleCreateComment('sqljs-seed-1', { body: '来自 sql.js 引擎的评论' });
    expect(commentRes.status).toBeLessThan(300);

    const labels = createLabelHandlers({
      db: db2,
      actor: { actorId: 'u-1', workspaceId: DEFAULT_WORKSPACE_ID },
    });
    const labelRes = labels.handleCreateLabel({ name: `sqljs-label-${Date.now()}`, colorToken: 'blue' });
    expect(labelRes.status).toBeLessThan(300);

    const milestones = createMilestoneHandlers({
      db: db2,
      actor: { actorId: 'u-1', workspaceId: DEFAULT_WORKSPACE_ID },
    });
    const msList = milestones.handleListMilestones({});
    expect(msList.status).toBe(200);

    expect(db2.hasPendingWrites()).toBe(true);
    db.close();
    db2.close();
  });
});
