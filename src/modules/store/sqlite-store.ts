import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  JsonDatabase,
  NodeSqliteEngine,
  importLegacySqliteIntoDb,
  jsonDirHasData,
  resolveJsonDirForDbPath,
  restoreJsonDirIntoDb,
} from './json-database';

import { canTransition, type StatusSchemeDefinition } from '@celerova/task-core';
import {
  GuardRejectedError,
  TaskNotFoundError,
  VersionConflictError,
} from './errors';
import { runTaskMigrations } from './migrations';
import { refreshAutoMilestonesAfterTaskChange } from './milestone-store';
import { emitTaskStatusNotifications } from './notification-store';

export { GuardRejectedError, TaskNotFoundError, VersionConflictError } from './errors';
export type TaskDatabase = JsonDatabase;

export interface TaskTableRow {
  id: string;
  title: string;
  status_id: string;
  status_category: string;
  priority: string;
  estimate: number | null;
  assignee_id: string | null;
  due_day: string | null;
  version: number;
  data_json: string;
  updated_at: string;
  workspace_id: string;
  project_id: string;
  type_id: string;
  code: string | null;
  description: string;
  created_by: string | null;
  owner_id: string | null;
  start_day: string | null;
  completed_at: string | null;
  created_at: string | null;
  archived_at: string | null;
  parent_id: string | null;
}

export function openTaskDatabase(dbPath = ':memory:'): JsonDatabase {
  const jsonDir = resolveJsonDirForDbPath(dbPath);
  const db = new JsonDatabase(new NodeSqliteEngine(), jsonDir);
  if (!jsonDir) {
    runTaskMigrations(db);
    return db;
  }
  if (jsonDirHasData(jsonDir)) {
    restoreJsonDirIntoDb(db, jsonDir, runTaskMigrations);
  } else if (fs.existsSync(/* turbopackIgnore: true */ dbPath)) {
    importLegacySqliteIntoDb(db, dbPath, runTaskMigrations);
  } else {
    runTaskMigrations(db);
    db.flushSync();
  }
  return db;
}

export interface SeedTaskInput {
  id: string;
  title: string;
  statusId: string;
  statusCategory: string;
  priority?: string;
  estimate?: number;
  assigneeId?: string;
  dueDay?: string;
  data?: Record<string, unknown>;
  fieldIndex?: Record<string, unknown>;
  workspaceId?: string;
  projectId?: string;
  typeId?: string;
  code?: string;
  description?: string;
  createdBy?: string;
  ownerId?: string;
  startDay?: string;
  completedAt?: string;
  createdAt?: string;
}

export function upsertFieldIndexValues(
  db: JsonDatabase,
  taskId: string,
  values: Record<string, unknown>,
): void {
  const deleteIdx = db.prepare('DELETE FROM task_field_value_index WHERE task_id = ? AND field_id = ?');
  const insertIdx = db.prepare(
    'INSERT INTO task_field_value_index (task_id, field_id, value_key, value_text, value_num) VALUES (?, ?, ?, ?, ?) ON CONFLICT(task_id, field_id, value_key) DO UPDATE SET value_text=excluded.value_text, value_num=excluded.value_num',
  );
  const writeOne = (fieldId: string, item: unknown, valueKey: string) => {
    if (item === null || item === undefined) return;
    if (typeof item === 'number') {
      if (Number.isFinite(item)) insertIdx.run(taskId, fieldId, valueKey, null, item);
      return;
    }
    if (typeof item === 'boolean') {
      insertIdx.run(taskId, fieldId, valueKey, item ? 'true' : 'false', item ? 1 : 0);
      return;
    }
    if (typeof item === 'string') {
      insertIdx.run(taskId, fieldId, valueKey, item, null);
    }
  };
  for (const [fieldId, value] of Object.entries(values)) {
    deleteIdx.run(taskId, fieldId);
    if (Array.isArray(value)) {
      const seen = new Set<string>();
      for (const item of value) {
        const key = String(item);
        if (item === null || item === undefined || seen.has(key)) continue;
        seen.add(key);
        writeOne(fieldId, item, key);
      }
    } else {
      writeOne(fieldId, value, '');
    }
  }
}

export function seedTaskRow(db: JsonDatabase, row: SeedTaskInput): void {
  const now = row.createdAt ?? new Date().toISOString();
  const ownerId = row.ownerId !== undefined
    ? row.ownerId
    : typeof row.data?.ownerId === 'string'
      ? row.data.ownerId
      : row.assigneeId ?? null;
  const startDay = row.startDay ?? (typeof row.data?.startDate === 'string' ? row.data.startDate : null);
  const run = db.transaction(() => {
    db.prepare(
      'INSERT INTO task (id, title, status_id, status_category, priority, estimate, assignee_id, due_day, version, data_json, updated_at, workspace_id, project_id, type_id, code, description, created_by, owner_id, start_day, completed_at, created_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      row.id,
      row.title,
      row.statusId,
      row.statusCategory,
      row.priority ?? 'normal',
      row.estimate ?? null,
      row.assigneeId ?? null,
      row.dueDay ?? null,
      JSON.stringify(row.data ?? {}),
      now,
      row.workspaceId ?? 'ws-default',
      row.projectId ?? 'proj-default',
      row.typeId ?? 'Task',
      row.code ?? row.id,
      row.description ?? '',
      row.createdBy ?? 'u-demo-1',
      ownerId,
      startDay,
      row.completedAt ?? null,
      now,
      null,
    );
    upsertFieldIndexValues(db, row.id, row.fieldIndex ?? {});
  });
  run();
}

export interface TransitionTxInput {
  taskId: string;
  toStatusId: string;
  expectedVersion: number;
  actorId: string;
  actorPermissions: ReadonlySet<string>;
  scheme: StatusSchemeDefinition;
  fieldIndex?: Record<string, unknown>;
  now?: () => string;
  faultBeforeOutbox?: () => void;
  /** 仅服务端审核命令内部使用，REST/命令层不得透传客户端输入 */
  skipReviewGuard?: boolean;
}

export function transitionTaskInTransaction(
  db: JsonDatabase,
  input: TransitionTxInput,
): { taskId: string; statusId: string; statusCategory: string; version: number } {
  const clock = input.now ?? (() => new Date().toISOString());

  const run = db.transaction(() => {
    const row = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow | undefined;
    if (!row) throw new TaskNotFoundError(input.taskId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);

    const data = JSON.parse(row.data_json || '{}') as Record<string, unknown>;
    const mergedData = { ...data, ...(input.fieldIndex ?? {}) };
    const guardValues: Record<string, unknown> = {
      ...mergedData,
      ownerId: mergedData.ownerId ?? row.owner_id,
      assignee: row.assignee_id,
      assigneeId: row.assignee_id,
      title: row.title,
      priority: row.priority,
    };

    const decision = canTransition({
      scheme: input.scheme,
      currentStatusId: row.status_id,
      toStatusId: input.toStatusId,
      context: { currentUser: input.actorId, values: guardValues },
    });
    if (!decision.allowed) throw new GuardRejectedError(decision.reason ?? 'unknown');

    const targetCategory =
      input.scheme.statuses.find((s) => s.id === input.toStatusId)?.category ?? row.status_category;
    if (targetCategory === 'done' && !input.skipReviewGuard) {
      const pendingReview = db.prepare("SELECT id FROM review WHERE task_id = ? AND status = 'pending' LIMIT 1").get(input.taskId);
      if (pendingReview) throw new GuardRejectedError('artifact_review_pending');
    }
    const now = clock();
    const completedAt = targetCategory === 'done' ? (row.completed_at ?? now) : null;

    const updated = db
      .prepare(
        'UPDATE task SET status_id = ?, status_category = ?, completed_at = ?, data_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
      )
      .run(input.toStatusId, targetCategory, completedAt, JSON.stringify(mergedData), now, input.taskId, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(input.taskId);

    upsertFieldIndexValues(db, input.taskId, input.fieldIndex ?? {});
    refreshAutoMilestonesAfterTaskChange(db, input.taskId, now);
    emitTaskStatusNotifications(db, {
      workspaceId: row.workspace_id, taskId: input.taskId, title: row.title,
      ownerId: row.owner_id, executorId: row.assignee_id, targetCategory,
      fromStatusId: row.status_id, toStatusId: input.toStatusId, actorId: input.actorId, nowIso: now,
    });

    db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(),
      input.taskId,
      'task.status_changed',
      JSON.stringify({ fromStatusId: row.status_id, toStatusId: input.toStatusId, actorId: input.actorId }),
      now,
    );

    if (input.faultBeforeOutbox) input.faultBeforeOutbox();

    db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)').run(
      randomUUID(),
      'task.status_changed',
      JSON.stringify({ taskId: input.taskId, fromStatusId: row.status_id, toStatusId: input.toStatusId, version: input.expectedVersion + 1 }),
      now,
    );

    return {
      taskId: input.taskId,
      statusId: input.toStatusId,
      statusCategory: targetCategory,
      version: input.expectedVersion + 1,
    };
  });

  return run();
}
