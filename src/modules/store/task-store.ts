import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import {
  IdempotencyConflictError,
  PermissionDeniedError,
  ProjectNotFoundError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import {
  canEditProjectTasks,
  canReadProject,
  getProjectById,
  getWorkspaceRole,
  type ProjectRecord,
} from './organization-store';
import { upsertFieldIndexValues, type TaskTableRow } from './sqlite-store';
import { validateCustomDataForTask } from './field-store';
import { emitTaskAssignmentNotifications } from './notification-store';

const PRIORITIES = new Set(['none', 'low', 'normal', 'high', 'urgent']);

const RESERVED_DATA_KEYS = new Set([
  'id', 'title', 'code', 'description', 'statusId', 'statusCategory', 'status_id', 'status_category',
  'priority', 'estimate', 'assigneeId', 'assignee_id', 'executorId', 'ownerId', 'dueDate', 'due_day',
  'startDate', 'start_day', 'endDate', 'version', 'workspaceId', 'projectId', 'typeId', 'createdBy',
  'created_by', 'createdAt', 'completedAt', 'archivedAt', 'data_json', 'updated_at',
]);

export interface TaskCreateInput {
  workspaceId: string;
  projectId: string;
  typeId: string;
  title: string;
  description?: string;
  priority?: string;
  ownerId?: string | null;
  executorId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  estimate?: number | null;
  data?: Record<string, unknown>;
  actorId: string;
  scheme: StatusSchemeDefinition;
  idempotencyKey?: string;
  now?: () => string;
}

export interface TaskUpdatePatch {
  title?: string;
  description?: string;
  priority?: string;
  ownerId?: string | null;
  executorId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  estimate?: number | null;
  data?: Record<string, unknown>;
}

export function getVisibleTaskContext(
  db: Database.Database,
  taskId: string,
  actorId: string,
): { row: TaskTableRow; project: ProjectRecord } | null {
  const row = db.prepare('SELECT * FROM task WHERE id = ?').get(taskId) as TaskTableRow | undefined;
  if (!row || row.archived_at !== null) return null;
  const project = getProjectById(db, row.project_id);
  if (!project || project.workspaceId !== row.workspace_id || project.status !== 'active') return null;
  if (!canReadProject(db, project, actorId)) return null;
  return { row, project };
}

function cleanCustomData(data: Record<string, unknown> | undefined): Record<string, unknown> {
  if (data === undefined) return {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new ValidationError('invalid_custom_data');
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (RESERVED_DATA_KEYS.has(key)) continue;
    if (value !== undefined && typeof value !== 'function' && typeof value !== 'symbol') clean[key] = value;
  }
  return clean;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).filter((key) => record[key] !== undefined).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`).join(',')}}`;
}

function normalizeDay(value: string | null | undefined, fieldName: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError(`invalid_${fieldName}`);
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ValidationError(`invalid_${fieldName}`);
  const parsed = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw new ValidationError(`invalid_${fieldName}`);
  }
  return day;
}

function normalizePriority(value: string | undefined): string {
  const priority = value ?? 'normal';
  if (!PRIORITIES.has(priority)) throw new ValidationError('invalid_priority');
  return priority;
}

function normalizeEstimate(value: number | null | undefined): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new ValidationError('invalid_estimate');
  return value;
}

function assertActiveWorkspacePrincipal(db: Database.Database, workspaceId: string, principalId: string | null, reason: string): void {
  if (principalId === null) return;
  if (typeof principalId !== 'string' || !getWorkspaceRole(db, principalId, workspaceId)) {
    throw new ValidationError(reason);
  }
}

function assertDateOrder(startDay: string | null, dueDay: string | null): void {
  if (startDay !== null && dueDay !== null && startDay > dueDay) {
    throw new ValidationError('date_range_invalid');
  }
}

function writeTaskAudit(
  db: Database.Database,
  input: { taskId: string; workspaceId: string; projectId: string; actorId: string; action: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), input.taskId, input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'task', input.taskId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, taskId: input.taskId, actorId: input.actorId }), input.now);
}

export function createTaskInTransaction(
  db: Database.Database,
  input: TaskCreateInput,
): { row: TaskTableRow; replayed: boolean } {
  return db.transaction(() => {
    const project = getProjectById(db, input.projectId);
    if (!project || project.workspaceId !== input.workspaceId) throw new ProjectNotFoundError(input.projectId);
    if (!canReadProject(db, project, input.actorId)) throw new ProjectNotFoundError(input.projectId);
    if (!canEditProjectTasks(db, project, input.actorId)) throw new PermissionDeniedError('task.create.forbidden');

    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) throw new ValidationError('task_title_required');
    const typeId = input.typeId.trim() || 'Task';
    const priority = normalizePriority(input.priority);
    const description = input.description === undefined ? '' : String(input.description);
    const estimate = normalizeEstimate(input.estimate);
    const startDay = normalizeDay(input.startDate, 'startDate');
    const dueDay = normalizeDay(input.dueDate, 'dueDate');
    assertDateOrder(startDay, dueDay);
    const ownerId = input.ownerId === undefined ? input.actorId : input.ownerId;
    const executorId = input.executorId === undefined ? null : input.executorId;
    assertActiveWorkspacePrincipal(db, input.workspaceId, ownerId, 'invalid_owner');
    assertActiveWorkspacePrincipal(db, input.workspaceId, executorId, 'invalid_executor');
    const customData = validateCustomDataForTask(db, {
      workspaceId: input.workspaceId, typeId, customData: cleanCustomData(input.data), isCreate: true,
    });

    const normalizedRequest = {
      workspaceId: input.workspaceId, projectId: input.projectId, typeId, title, description, priority,
      ownerId, executorId, startDate: startDay, dueDate: dueDay, estimate, data: customData,
    };
    const requestJson = canonicalJson(normalizedRequest);

    if (input.idempotencyKey) {
      const existingKey = db
        .prepare('SELECT command_type, request_json, result_json FROM command_idempotency WHERE workspace_id = ? AND actor_id = ? AND idempotency_key = ?')
        .get(input.workspaceId, input.actorId, input.idempotencyKey) as { command_type: string; request_json: string; result_json: string } | undefined;
      if (existingKey) {
        if (existingKey.command_type !== 'task.create' || existingKey.request_json !== requestJson) {
          throw new IdempotencyConflictError(input.idempotencyKey);
        }
        const saved = JSON.parse(existingKey.result_json) as { taskId: string };
        const existingRow = db.prepare('SELECT * FROM task WHERE id = ?').get(saved.taskId) as TaskTableRow;
        return { row: existingRow, replayed: true };
      }
    }

    const defaultStatusId = input.scheme.defaultStatus
      ?? input.scheme.statuses.find((s) => s.enabled !== false)?.id;
    const statusDef = input.scheme.statuses.find((s) => s.id === defaultStatusId && s.enabled !== false);
    if (!statusDef) throw new ValidationError('status_scheme_has_no_enabled_default_status');

    const now = (input.now ?? (() => new Date().toISOString()))();
    const id = `task_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const nextCodeRow = db.prepare('SELECT COALESCE(MAX(rowid), 0) + 1 AS next FROM task').get() as { next: number };
    const code = `T-${nextCodeRow.next}`;
    const completedAt = statusDef.category === 'done' ? now : null;

    db.prepare(
      'INSERT INTO task (id, title, status_id, status_category, priority, estimate, assignee_id, due_day, version, data_json, updated_at, workspace_id, project_id, type_id, code, description, created_by, owner_id, start_day, completed_at, created_at, archived_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      id, title, statusDef.id, statusDef.category ?? 'todo', priority, estimate, executorId, dueDay,
      JSON.stringify(customData), now, input.workspaceId, input.projectId, typeId, code, description,
      input.actorId, ownerId, startDay, completedAt, now, null,
    );
    upsertFieldIndexValues(db, id, customData);

    writeTaskAudit(db, {
      taskId: id, workspaceId: input.workspaceId, projectId: input.projectId, actorId: input.actorId,
      action: 'task.created', now,
      payload: { after: { title, typeId, statusId: statusDef.id, priority, ownerId, executorId, dueDate: dueDay } },
    });

    if (input.idempotencyKey) {
      db.prepare('INSERT INTO command_idempotency (workspace_id, actor_id, idempotency_key, command_type, request_json, result_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(input.workspaceId, input.actorId, input.idempotencyKey, 'task.create', requestJson, JSON.stringify({ taskId: id }), now);
    }

    return { row: db.prepare('SELECT * FROM task WHERE id = ?').get(id) as TaskTableRow, replayed: false };
  })();
}

export function updateTaskInTransaction(
  db: Database.Database,
  input: { taskId: string; expectedVersion: number; actorId: string; patch: TaskUpdatePatch; now?: () => string },
): TaskTableRow {
  return db.transaction(() => {
    const found = getVisibleTaskContext(db, input.taskId, input.actorId);
    if (!found) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, found.project, input.actorId)) throw new PermissionDeniedError('task.update.forbidden');
    if (found.row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);

    const patch = input.patch ?? {};
    const nextTitle = patch.title === undefined ? found.row.title : String(patch.title).trim();
    if (!nextTitle) throw new ValidationError('task_title_required');
    const nextPriority = patch.priority === undefined ? found.row.priority : normalizePriority(patch.priority);
    const nextDescription = patch.description === undefined ? found.row.description : String(patch.description);
    const nextEstimate = patch.estimate === undefined ? found.row.estimate : normalizeEstimate(patch.estimate);
    const nextOwnerId = patch.ownerId === undefined ? found.row.owner_id : patch.ownerId;
    const nextExecutorId = patch.executorId === undefined ? found.row.assignee_id : patch.executorId;
    const nextStartDay = patch.startDate === undefined ? found.row.start_day : normalizeDay(patch.startDate, 'startDate');
    const nextDueDay = patch.dueDate === undefined ? found.row.due_day : normalizeDay(patch.dueDate, 'dueDate');
    assertDateOrder(nextStartDay, nextDueDay);
    assertActiveWorkspacePrincipal(db, found.row.workspace_id, nextOwnerId, 'invalid_owner');
    assertActiveWorkspacePrincipal(db, found.row.workspace_id, nextExecutorId, 'invalid_executor');

    const cleanPatchData = patch.data === undefined ? {} : cleanCustomData(patch.data);
    const existingData = JSON.parse(found.row.data_json || '{}') as Record<string, unknown>;
    const mergedData = patch.data === undefined
      ? existingData
      : validateCustomDataForTask(db, {
          workspaceId: found.row.workspace_id, typeId: found.row.type_id, customData: cleanPatchData, existingData, isCreate: false,
        });
    const indexPatch: Record<string, unknown> = {};
    for (const key of Object.keys(cleanPatchData)) indexPatch[key] = mergedData[key];
    const now = (input.now ?? (() => new Date().toISOString()))();

    const updated = db.prepare(
      'UPDATE task SET title = ?, description = ?, priority = ?, estimate = ?, owner_id = ?, assignee_id = ?, start_day = ?, due_day = ?, data_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
    ).run(nextTitle, nextDescription, nextPriority, nextEstimate, nextOwnerId, nextExecutorId, nextStartDay, nextDueDay, JSON.stringify(mergedData), now, input.taskId, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(input.taskId);

    upsertFieldIndexValues(db, input.taskId, indexPatch);
    const beforeFields: Record<string, unknown> = {
      title: found.row.title, priority: found.row.priority, description: found.row.description,
      estimate: found.row.estimate, ownerId: found.row.owner_id, executorId: found.row.assignee_id,
      dueDate: found.row.due_day, startDate: found.row.start_day, ...existingData,
    };
    const afterFields: Record<string, unknown> = {
      title: nextTitle, priority: nextPriority, description: nextDescription,
      estimate: nextEstimate, ownerId: nextOwnerId, executorId: nextExecutorId,
      dueDate: nextDueDay, startDate: nextStartDay, ...mergedData,
    };
    const changedBefore: Record<string, unknown> = {};
    const changedAfter: Record<string, unknown> = {};
    const allKeys = new Set([...Object.keys(beforeFields), ...Object.keys(afterFields)]);
    for (const key of allKeys) {
      if (JSON.stringify(beforeFields[key]) !== JSON.stringify(afterFields[key])) {
        changedBefore[key] = beforeFields[key] ?? null;
        changedAfter[key] = afterFields[key] ?? null;
      }
    }
    writeTaskAudit(db, {
      taskId: input.taskId, workspaceId: found.row.workspace_id, projectId: found.row.project_id,
      actorId: input.actorId, action: 'task.updated', now,
      payload: { before: changedBefore, after: changedAfter },
    });
    if (nextOwnerId !== found.row.owner_id || nextExecutorId !== found.row.assignee_id) {
      emitTaskAssignmentNotifications(db, {
        workspaceId: found.row.workspace_id, taskId: input.taskId, title: nextTitle,
        oldOwnerId: found.row.owner_id, newOwnerId: nextOwnerId,
        oldExecutorId: found.row.assignee_id, newExecutorId: nextExecutorId, actorId: input.actorId,
      });
    }

    return db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow;
  })();
}

export function archiveTaskInTransaction(
  db: Database.Database,
  input: { taskId: string; expectedVersion: number; actorId: string; now?: () => string },
): { taskId: string; version: number } {
  return db.transaction(() => {
    const found = getVisibleTaskContext(db, input.taskId, input.actorId);
    if (!found) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, found.project, input.actorId)) throw new PermissionDeniedError('task.archive.forbidden');
    if (found.row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);
    const now = (input.now ?? (() => new Date().toISOString()))();
    const updated = db.prepare('UPDATE task SET archived_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
      .run(now, now, input.taskId, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(input.taskId);
    writeTaskAudit(db, {
      taskId: input.taskId, workspaceId: found.row.workspace_id, projectId: found.row.project_id,
      actorId: input.actorId, action: 'task.archived', now,
      payload: { before: { archivedAt: null }, after: { archivedAt: now } },
    });
    return { taskId: input.taskId, version: input.expectedVersion + 1 };
  })();
}
