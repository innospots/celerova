import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';

import { canTransition, type StatusSchemeDefinition } from '@celerova/task-core';

export type TaskDatabase = Database.Database;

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
}

export class TaskNotFoundError extends Error {
  constructor(id: string) {
    super(`Task not found: ${id}`);
    this.name = 'TaskNotFoundError';
  }
}

export class VersionConflictError extends Error {
  constructor(id: string) {
    super(`Version conflict for task: ${id}`);
    this.name = 'VersionConflictError';
  }
}

export class GuardRejectedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Transition guard rejected: ${reason}`);
    this.name = 'GuardRejectedError';
    this.reason = reason;
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS task (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status_id TEXT NOT NULL,
  status_category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  estimate REAL,
  assignee_id TEXT,
  due_day TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_task_status_id ON task(status_id);
CREATE INDEX IF NOT EXISTS idx_task_status_category ON task(status_category);
CREATE INDEX IF NOT EXISTS idx_task_priority ON task(priority);

CREATE TABLE IF NOT EXISTS task_field_value_index (
  task_id TEXT NOT NULL,
  field_id TEXT NOT NULL,
  value_text TEXT,
  value_num REAL,
  PRIMARY KEY (task_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_task_field_text ON task_field_value_index(field_id, value_text);
CREATE INDEX IF NOT EXISTS idx_task_field_num ON task_field_value_index(field_id, value_num);

CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_task ON activity(task_id);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT
);
`;

export function openTaskDatabase(dbPath = ':memory:'): Database.Database {
  const db = new Database(dbPath);
  if (dbPath !== ':memory:') db.pragma('journal_mode = WAL');
  db.exec(SCHEMA_SQL);
  return db;
}

export function seedTaskRow(
  db: Database.Database,
  row: {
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
  },
): void {
  const now = new Date().toISOString();
  const run = db.transaction(() => {
    db.prepare(
      'INSERT INTO task (id, title, status_id, status_category, priority, estimate, assignee_id, due_day, version, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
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
    );
    const upsertIdx = db.prepare(
      'INSERT INTO task_field_value_index (task_id, field_id, value_text, value_num) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, field_id) DO UPDATE SET value_text=excluded.value_text, value_num=excluded.value_num',
    );
    for (const [fieldId, value] of Object.entries(row.fieldIndex ?? {})) {
      upsertIdx.run(row.id, fieldId, typeof value === 'number' ? null : value === null || value === undefined ? null : String(value), typeof value === 'number' ? value : null);
    }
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
  /** 仅用于测试模拟 outbox 写入前崩溃以验证四表整体回滚 */
  faultBeforeOutbox?: () => void;
}

export function transitionTaskInTransaction(
  db: Database.Database,
  input: TransitionTxInput,
): { taskId: string; statusId: string; statusCategory: string; version: number } {
  const clock = input.now ?? (() => new Date().toISOString());

  const run = db.transaction(() => {
    const row = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow | undefined;
    if (!row) throw new TaskNotFoundError(input.taskId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);

    const data = JSON.parse(row.data_json || '{}') as Record<string, unknown>;
    const mergedData = { ...data, ...(input.fieldIndex ?? {}) };
    const guardValues: Record<string, unknown> = { ...mergedData, title: row.title, priority: row.priority };

    const decision = canTransition({
      scheme: input.scheme,
      currentStatusId: row.status_id,
      toStatusId: input.toStatusId,
      context: { currentUser: input.actorId, values: guardValues },
    });
    if (!decision.allowed) throw new GuardRejectedError(decision.reason ?? 'unknown');

    const targetCategory =
      input.scheme.statuses.find((s) => s.id === input.toStatusId)?.category ?? row.status_category;
    const now = clock();

    const updated = db
      .prepare(
        'UPDATE task SET status_id = ?, status_category = ?, data_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
      )
      .run(input.toStatusId, targetCategory, JSON.stringify(mergedData), now, input.taskId, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(input.taskId);

    const upsertIdx = db.prepare(
      'INSERT INTO task_field_value_index (task_id, field_id, value_text, value_num) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, field_id) DO UPDATE SET value_text=excluded.value_text, value_num=excluded.value_num',
    );
    for (const [fieldId, value] of Object.entries(input.fieldIndex ?? {})) {
      upsertIdx.run(input.taskId, fieldId, typeof value === 'number' ? null : value === null || value === undefined ? null : String(value), typeof value === 'number' ? value : null);
    }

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
