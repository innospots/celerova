import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import {
  LabelNotFoundError,
  PermissionDeniedError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import { canEditProjectTasks, getWorkspaceRole } from './organization-store';
import { getVisibleTaskContext } from './task-store';
import type { TaskTableRow } from './sqlite-store';

export interface LabelRecord {
  id: string;
  workspaceId: string;
  name: string;
  colorToken: string;
  lifecycle: 'active' | 'archived';
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

interface LabelTableRow {
  id: string;
  workspace_id: string;
  name: string;
  color_token: string;
  lifecycle: 'active' | 'archived';
  version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

function rowToRecord(row: LabelTableRow): LabelRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    colorToken: row.color_token,
    lifecycle: row.lifecycle,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function labelToApi(entry: { record: LabelRecord; taskCount?: number }): Record<string, unknown> {
  return {
    id: entry.record.id,
    labelId: entry.record.id,
    name: entry.record.name,
    label: entry.record.name,
    colorToken: entry.record.colorToken,
    lifecycle: entry.record.lifecycle,
    version: entry.record.version,
    ...(entry.taskCount !== undefined ? { taskCount: entry.taskCount } : {}),
  };
}

function normalizeName(value: unknown): string {
  if (typeof value !== 'string') throw new ValidationError('label_name_required');
  const name = value.trim();
  if (!name) throw new ValidationError('label_name_required');
  if (name.length > 40) throw new ValidationError('label_name_too_long');
  return name;
}

function normalizeColor(value?: string): string {
  if (value === undefined || value === null || value === '') return 'gray';
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > 32) throw new ValidationError('invalid_label_color');
  return value.trim();
}

function writeLabelAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; resourceType: string; resourceId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, input.resourceType, input.resourceId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
}

export function createLabel(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; name: string; colorToken?: string },
): LabelRecord {
  return db.transaction(() => {
    const role = getWorkspaceRole(db, input.actorId, input.workspaceId);
    if (!role || role === 'guest') throw new PermissionDeniedError('label.create.forbidden');
    const name = normalizeName(input.name);
    const colorToken = normalizeColor(input.colorToken);

    const dup = db.prepare('SELECT id FROM label WHERE workspace_id = ? AND LOWER(name) = LOWER(?)').get(input.workspaceId, name);
    if (dup) throw new ValidationError('label_already_exists');

    const now = new Date().toISOString();
    const id = `lbl_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    try {
      db.prepare(
        "INSERT INTO label (id, workspace_id, name, color_token, lifecycle, version, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, 'active', 1, ?, ?, ?)",
      ).run(id, input.workspaceId, name, colorToken, input.actorId, now, now);
    } catch (err) {
      if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) throw new ValidationError('label_already_exists');
      throw err;
    }
    writeLabelAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'label.created', resourceType: 'label', resourceId: id, now,
      payload: { name, colorToken },
    });
    return rowToRecord(db.prepare('SELECT * FROM label WHERE id = ?').get(id) as LabelTableRow);
  })();
}

export function updateLabel(
  db: Database.Database,
  input: { workspaceId: string; labelId: string; actorId: string; expectedVersion: number; name?: string; colorToken?: string; lifecycle?: 'active' | 'archived' },
): LabelRecord {
  return db.transaction(() => {
    const role = getWorkspaceRole(db, input.actorId, input.workspaceId);
    if (role !== 'owner' && role !== 'admin') throw new PermissionDeniedError('label.manage.forbidden');
    const row = db.prepare('SELECT * FROM label WHERE workspace_id = ? AND id = ?').get(input.workspaceId, input.labelId) as LabelTableRow | undefined;
    if (!row) throw new LabelNotFoundError(input.labelId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.labelId);

    const nextName = input.name === undefined ? row.name : normalizeName(input.name);
    if (nextName.toLowerCase() !== row.name.toLowerCase() || nextName !== row.name) {
      const dup = db.prepare('SELECT id FROM label WHERE workspace_id = ? AND LOWER(name) = LOWER(?) AND id != ?').get(input.workspaceId, nextName, row.id);
      if (dup) throw new ValidationError('label_already_exists');
    }
    const nextColor = input.colorToken === undefined ? row.color_token : normalizeColor(input.colorToken);
    const nextLifecycle = input.lifecycle ?? row.lifecycle;
    if (nextLifecycle !== 'active' && nextLifecycle !== 'archived') throw new ValidationError('invalid_label_lifecycle');

    const now = new Date().toISOString();
    const updated = db.prepare('UPDATE label SET name = ?, color_token = ?, lifecycle = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
      .run(nextName, nextColor, nextLifecycle, now, row.id, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(row.id);

    writeLabelAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'label.updated', resourceType: 'label', resourceId: row.id, now,
      payload: { before: { name: row.name, lifecycle: row.lifecycle, colorToken: row.color_token }, after: { name: nextName, lifecycle: nextLifecycle, colorToken: nextColor } },
    });
    return rowToRecord(db.prepare('SELECT * FROM label WHERE id = ?').get(row.id) as LabelTableRow);
  })();
}

export function listLabels(
  db: Database.Database,
  opts: { workspaceId: string; includeArchived?: boolean },
): Array<{ record: LabelRecord; taskCount: number }> {
  const where = opts.includeArchived ? 'workspace_id = ?' : "workspace_id = ? AND lifecycle = 'active'";
  const rows = db.prepare(`SELECT * FROM label WHERE ${where} ORDER BY created_at ASC, id ASC`).all(opts.workspaceId) as LabelTableRow[];
  const countStmt = db.prepare('SELECT COUNT(*) AS c FROM task_label tl JOIN task t ON t.id = tl.task_id WHERE tl.label_id = ? AND t.archived_at IS NULL');
  return rows.map((row) => ({
    record: rowToRecord(row),
    taskCount: (countStmt.get(row.id) as { c: number }).c,
  }));
}

export function getLabelIdsForTask(db: Database.Database, taskId: string): string[] {
  const rows = db.prepare('SELECT label_id FROM task_label WHERE task_id = ? ORDER BY rowid ASC').all(taskId) as Array<{ label_id: string }>;
  return rows.map((r) => r.label_id);
}

export function getLabelIdsForTasks(db: Database.Database, taskIds: string[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const id of taskIds) map.set(id, []);
  if (taskIds.length === 0) return map;
  const placeholders = taskIds.map(() => '?').join(', ');
  const rows = db.prepare(`SELECT task_id, label_id FROM task_label WHERE task_id IN (${placeholders}) ORDER BY rowid ASC`)
    .all(...taskIds) as Array<{ task_id: string; label_id: string }>;
  for (const r of rows) map.get(r.task_id)?.push(r.label_id);
  return map;
}

export function getLabelsForTask(db: Database.Database, taskId: string): LabelRecord[] {
  const rows = db.prepare(
    'SELECT l.* FROM task_label tl JOIN label l ON l.id = tl.label_id WHERE tl.task_id = ? ORDER BY l.created_at ASC, l.id ASC',
  ).all(taskId) as LabelTableRow[];
  return rows.map(rowToRecord);
}

export function setTaskLabelsInTransaction(
  db: Database.Database,
  input: { taskId: string; actorId: string; labelIds: string[]; expectedVersion: number },
): { row: TaskTableRow; labels: LabelRecord[] } {
  return db.transaction(() => {
    const found = getVisibleTaskContext(db, input.taskId, input.actorId);
    if (!found) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, found.project, input.actorId)) throw new PermissionDeniedError('task.labels.forbidden');
    if (found.row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);
    if (!Array.isArray(input.labelIds) || !input.labelIds.every((x) => typeof x === 'string' && x.trim().length > 0)) {
      throw new ValidationError('invalid_label_ids');
    }

    const nextIds = [...new Set(input.labelIds)];
    const oldIds = getLabelIdsForTask(db, input.taskId);
    const oldSet = new Set(oldIds);

    const workspaceLabels = db.prepare('SELECT * FROM label WHERE workspace_id = ?').all(found.row.workspace_id) as LabelTableRow[];
    const byId = new Map(workspaceLabels.map((l) => [l.id, rowToRecord(l)]));
    for (const id of nextIds) {
      const label = byId.get(id);
      if (!label) throw new ValidationError(`unknown_label:${id}`);
      if (label.lifecycle !== 'active' && !oldSet.has(id)) throw new ValidationError(`label_archived:${id}`);
    }

    const now = new Date().toISOString();
    db.prepare('DELETE FROM task_label WHERE task_id = ?').run(input.taskId);
    const ins = db.prepare('INSERT INTO task_label (task_id, label_id, created_at) VALUES (?, ?, ?)');
    for (const id of nextIds) ins.run(input.taskId, id, now);

    const upd = db.prepare('UPDATE task SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
      .run(now, input.taskId, input.expectedVersion);
    if (upd.changes !== 1) throw new VersionConflictError(input.taskId);

    db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(), input.taskId, 'task.updated',
      JSON.stringify({ before: { labelIds: oldIds }, after: { labelIds: nextIds }, actorId: input.actorId }), now,
    );
    writeLabelAudit(db, {
      workspaceId: found.row.workspace_id, actorId: input.actorId, action: 'task.labels_updated', resourceType: 'task', resourceId: input.taskId, now,
      payload: { before: { labelIds: oldIds }, after: { labelIds: nextIds } },
    });

    const fresh = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow;
    return { row: fresh, labels: getLabelsForTask(db, input.taskId) };
  })();
}
