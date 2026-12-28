import fs from 'node:fs';
import path from 'node:path';
import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_SCHEME } from './presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from './query-fields';
import { createTaskHandlers } from './task-handlers';

type TaskHandlers = ReturnType<typeof createTaskHandlers>;

const globalStore = globalThis as unknown as {
  __celerovaTaskDb?: TaskDatabase;
  __celerovaTaskHandlers?: TaskHandlers;
};

function seedIfEmpty(db: TaskDatabase): void {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c;
  if (count > 0) return;
  const demo = [
    { id: 'seed-1', title: '梳理需求边界', statusId: 'todo', statusCategory: 'todo', priority: 'high', estimate: 5, assigneeId: 'u-demo-1', dueDay: '2026-12-20', data: { startDate: '2026-12-18', endDate: '2026-12-20' } },
    { id: 'seed-2', title: '设计系统模型', statusId: 'todo', statusCategory: 'todo', priority: 'normal', estimate: 8, assigneeId: 'u-other', dueDay: '2026-12-22', data: { startDate: '2026-12-19', endDate: '2026-12-22' } },
    { id: 'seed-3', title: '接口与权限联调', statusId: 'active', statusCategory: 'active', priority: 'urgent', estimate: 13, assigneeId: 'u-demo-1', dueDay: '2026-12-24', data: { startDate: '2026-12-20', endDate: '2026-12-24' } },
    { id: 'seed-4', title: '前端看板集成', statusId: 'active', statusCategory: 'active', priority: 'high', estimate: 8, assigneeId: 'u-other', dueDay: '2026-12-23', data: { startDate: '2026-12-19', endDate: '2026-12-23' } },
    { id: 'seed-5', title: '评审方案 v1', statusId: 'review', statusCategory: 'review', priority: 'normal', estimate: 3, assigneeId: 'u-demo-1', dueDay: '2026-12-21', data: { startDate: '2026-12-20', endDate: '2026-12-21' } },
    { id: 'seed-6', title: '归档旧原型', statusId: 'done', statusCategory: 'done', priority: 'low', estimate: 2, assigneeId: 'u-demo-1', dueDay: '2026-12-15', data: { startDate: '2026-12-14', endDate: '2026-12-15' } },
    { id: 'seed-7', title: '废弃重复提案', statusId: 'canceled', statusCategory: 'canceled', priority: 'low', estimate: 1, assigneeId: 'u-other', dueDay: '2026-12-14', data: { startDate: '2026-12-13', endDate: '2026-12-14' } },
  ];
  for (const row of demo) {
    seedTaskRow(db, {
      ...row,
      data: { ...row.data, ownerId: row.assigneeId },
    });
  }
}

export function getDefaultTaskHandlers(): TaskHandlers {
  if (globalStore.__celerovaTaskHandlers) return globalStore.__celerovaTaskHandlers;
  const dbPath = process.env.TASK_DB_PATH || path.join(process.cwd(), '.data', 'tasks.sqlite');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = globalStore.__celerovaTaskDb ?? openTaskDatabase(dbPath);
  seedIfEmpty(db);
  globalStore.__celerovaTaskDb = db;
  globalStore.__celerovaTaskHandlers = createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
  });
  return globalStore.__celerovaTaskHandlers;
}
