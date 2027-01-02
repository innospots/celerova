import fs from 'node:fs';
import path from 'node:path';
import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_ACTOR_ID, DEFAULT_PROJECT_ID, DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from './presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from './query-fields';
import { createTaskHandlers } from './task-handlers';
import { createProjectHandlers } from './project-handlers';
import { createFieldHandlers } from './field-handlers';
import { createMemberHandlers } from './member-handlers';
import { createMilestoneHandlers } from './milestone-handlers';
import { createCollaborationHandlers } from './collaboration-handlers';
import { createNotificationHandlers } from './notification-handlers';
import { createLabelHandlers } from './label-handlers';
import { createSavedQueryHandlers } from './saved-query-handlers';
import { createNavigationHandlers } from './navigation-handlers';
import { createReviewHandlers } from './review-handlers';
import { createRelationHandlers } from './relation-handlers';
import { createAgentProfileHandlers } from './agent-profile-handlers';
import { createRunHandlers } from './run-handlers';
import { createBotTokenHandlers } from './bot-token-handlers';
import { createCapabilitiesHandlers } from './capabilities-handlers';
import { createWorkspacePlanHandlers } from './workspace-plan-handlers';
import { getCurrentKvDatabase } from './kv-dataset-store';

type TaskHandlers = ReturnType<typeof createTaskHandlers>;
type ProjectHandlers = ReturnType<typeof createProjectHandlers>;
type FieldHandlers = ReturnType<typeof createFieldHandlers>;

const globalStore = globalThis as unknown as {
  __celerovaTaskDb?: TaskDatabase;
  __celerovaTaskHandlers?: TaskHandlers;
  __celerovaTaskHandlersDb?: TaskDatabase;
  __celerovaKvDbRef?: TaskDatabase;
  __celerovaProjectHandlers?: ProjectHandlers;
  __celerovaProjectHandlersDb?: TaskDatabase;
};

function seedIfEmpty(db: TaskDatabase): void {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c;
  if (count > 0) {
    ensureSeedTeammateProjectAccess(db);
    return;
  }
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
      workspaceId: DEFAULT_WORKSPACE_ID,
      projectId: DEFAULT_PROJECT_ID,
      typeId: 'Task',
      ownerId: row.assigneeId,
      data: { ...row.data, ownerId: row.assigneeId },
    });
  }
  db.prepare('INSERT OR IGNORE INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('u-other', 'user', 'Demo Teammate', 'active', new Date().toISOString(), new Date().toISOString());
  db.prepare('INSERT OR IGNORE INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)')
    .run(DEFAULT_WORKSPACE_ID, 'u-other', 'member', new Date().toISOString());
  ensureSeedTeammateProjectAccess(db);
}

function ensureSeedTeammateProjectAccess(db: TaskDatabase): void {
  db.prepare(
    `INSERT OR IGNORE INTO project_member (project_id, principal_id, role, created_at)
     SELECT ?, 'u-other', 'editor', ? WHERE EXISTS (SELECT 1 FROM principal WHERE id = 'u-other') AND EXISTS (SELECT 1 FROM project WHERE id = ?)`,
  ).run(DEFAULT_PROJECT_ID, new Date().toISOString(), DEFAULT_PROJECT_ID);
}

export function getDefaultTaskDatabase(): TaskDatabase {
  const kvDb = getCurrentKvDatabase();
  if (kvDb) {
    if (globalStore.__celerovaKvDbRef !== kvDb) {
      globalStore.__celerovaKvDbRef = kvDb;
      seedIfEmpty(kvDb);
    }
    return kvDb;
  }
  if (!globalStore.__celerovaTaskDb) {
    const dbPath = process.env.TASK_DB_PATH || path.join(process.cwd(), '.data', 'tasks.sqlite');
    if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = openTaskDatabase(dbPath);
    seedIfEmpty(db);
    globalStore.__celerovaTaskDb = db;
  }
  return globalStore.__celerovaTaskDb;
}

export function getDefaultTaskHandlers(): TaskHandlers {
  const db = getDefaultTaskDatabase();
  if (globalStore.__celerovaTaskHandlers && globalStore.__celerovaTaskHandlersDb === db) {
    return globalStore.__celerovaTaskHandlers;
  }
  globalStore.__celerovaTaskHandlersDb = db;
  globalStore.__celerovaTaskHandlers = createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    schemesByType: PRESET_SCHEMES_BY_TYPE,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
    actor: { actorId: process.env.TASK_ACTOR_ID || DEFAULT_ACTOR_ID, workspaceId: DEFAULT_WORKSPACE_ID },
  });
  return globalStore.__celerovaTaskHandlers;
}

export function getDefaultProjectHandlers(): ProjectHandlers {
  const db = getDefaultTaskDatabase();
  if (!globalStore.__celerovaProjectHandlers || globalStore.__celerovaProjectHandlersDb !== db) {
    globalStore.__celerovaProjectHandlers = createProjectHandlers({
      db,
      actor: { actorId: process.env.TASK_ACTOR_ID || DEFAULT_ACTOR_ID, workspaceId: DEFAULT_WORKSPACE_ID },
    });
    globalStore.__celerovaProjectHandlersDb = db;
  }
  return globalStore.__celerovaProjectHandlers;
}

export function getTaskHandlersForActor(actorId: string): TaskHandlers {
  return createTaskHandlers({
    db: getDefaultTaskDatabase(),
    scheme: DEFAULT_SCHEME,
    schemesByType: PRESET_SCHEMES_BY_TYPE,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getProjectHandlersForActor(actorId: string): ProjectHandlers {
  return createProjectHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getFieldHandlersForActor(actorId: string): FieldHandlers {
  return createFieldHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getDefaultFieldHandlers(): FieldHandlers {
  return getFieldHandlersForActor(process.env.TASK_ACTOR_ID || DEFAULT_ACTOR_ID);
}

export function getMemberHandlersForActor(actorId: string): ReturnType<typeof createMemberHandlers> {
  return createMemberHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getMilestoneHandlersForActor(actorId: string): ReturnType<typeof createMilestoneHandlers> {
  return createMilestoneHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getCollaborationHandlersForActor(actorId: string): ReturnType<typeof createCollaborationHandlers> {
  return createCollaborationHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getNotificationHandlersForActor(actorId: string): ReturnType<typeof createNotificationHandlers> {
  return createNotificationHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getLabelHandlersForActor(actorId: string): ReturnType<typeof createLabelHandlers> {
  return createLabelHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getSavedQueryHandlersForActor(actorId: string): ReturnType<typeof createSavedQueryHandlers> {
  return createSavedQueryHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getNavigationHandlersForActor(actorId: string): ReturnType<typeof createNavigationHandlers> {
  return createNavigationHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getReviewHandlersForActor(actorId: string): ReturnType<typeof createReviewHandlers> {
  return createReviewHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getRelationHandlersForActor(actorId: string): ReturnType<typeof createRelationHandlers> {
  return createRelationHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getAgentProfileHandlersForActor(actorId: string): ReturnType<typeof createAgentProfileHandlers> {
  return createAgentProfileHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getRunHandlersForActor(actorId: string): ReturnType<typeof createRunHandlers> {
  return createRunHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getBotTokenHandlersForActor(actorId: string): ReturnType<typeof createBotTokenHandlers> {
  return createBotTokenHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getCapabilitiesHandlersForActor(actorId: string): ReturnType<typeof createCapabilitiesHandlers> {
  return createCapabilitiesHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}

export function getWorkspacePlanHandlersForActor(actorId: string): ReturnType<typeof createWorkspacePlanHandlers> {
  return createWorkspacePlanHandlers({
    db: getDefaultTaskDatabase(),
    actor: { actorId, workspaceId: DEFAULT_WORKSPACE_ID },
  });
}
