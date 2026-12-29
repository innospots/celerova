import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import {
  CommentNotFoundError,
  GuardRejectedError,
  PermissionDeniedError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import { canEditProjectTasks, canManageProject, canReadProject, getWorkspaceRole, type ProjectRecord } from './organization-store';
import { getVisibleTaskContext } from './task-store';
import { emitCommentNotifications } from './notification-store';

export const SUBSCRIPTION_EVENTS = ['comment', 'mention', 'status', 'update'] as const;
const DEFAULT_EVENTS_JSON = JSON.stringify(['comment', 'mention', 'status', 'update']);

export interface CommentApiItem {
  id: string;
  taskId: string;
  parentCommentId: string | null;
  body: string;
  kind: string;
  createdBy: string;
  authorName: string;
  mentionPrincipalIds: string[];
  createdAt: string;
  updatedAt: string;
  editedAt: string | null;
  deleted: boolean;
  version: number;
  replies: CommentApiItem[];
}

interface CommentTableRow {
  id: string;
  workspace_id: string;
  task_id: string;
  parent_comment_id: string | null;
  body: string;
  kind: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  version: number;
}

export function parseMentionIds(body: string, explicit?: string[]): string[] {
  const tokens = [...body.matchAll(/@([A-Za-z0-9_-]+)/g)].map((m) => m[1]!);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of [...(explicit ?? []), ...tokens]) {
    if (typeof id !== 'string' || !id) continue;
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function normalizeBody(body: unknown): string {
  if (typeof body !== 'string') throw new ValidationError('comment_body_required');
  const text = body.trim();
  if (!text) throw new ValidationError('comment_body_required');
  if (text.length > 10_000) throw new ValidationError('comment_body_too_long');
  return text;
}

function validateMentionTargets(db: Database.Database, workspaceId: string, project: ProjectRecord, mentionIds: string[]): void {
  for (const id of mentionIds) {
    if (!getWorkspaceRole(db, id, workspaceId) || !canReadProject(db, project, id)) {
      throw new ValidationError(`mention_principal_not_authorized:${id}`);
    }
  }
}

function requireReadableTask(db: Database.Database, taskId: string, actorId: string): { project: ProjectRecord; workspaceId: string } {
  const found = getVisibleTaskContext(db, taskId, actorId);
  if (!found) throw new TaskNotFoundError(taskId);
  return { project: found.project, workspaceId: found.row.workspace_id };
}

function getCommentRow(db: Database.Database, commentId: string, taskId: string): CommentTableRow {
  const row = db.prepare('SELECT * FROM comment WHERE id = ?').get(commentId) as CommentTableRow | undefined;
  if (!row || row.task_id !== taskId) throw new CommentNotFoundError(commentId);
  return row;
}

function syncMentions(db: Database.Database, commentId: string, mentionIds: string[], now: string): void {
  db.prepare('DELETE FROM comment_mention WHERE comment_id = ?').run(commentId);
  const stmt = db.prepare('INSERT INTO comment_mention (comment_id, principal_id, created_at) VALUES (?, ?, ?)');
  for (const id of mentionIds) stmt.run(commentId, id, now);
}

function writeCommentAudit(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; commentId: string; actorId: string; action: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
    randomUUID(), input.taskId, input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now,
  );
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'comment', input.commentId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, taskId: input.taskId, commentId: input.commentId }), input.now);
}

function toItem(db: Database.Database, row: CommentTableRow): CommentApiItem {
  const author = db.prepare('SELECT name FROM principal WHERE id = ?').get(row.created_by) as { name: string } | undefined;
  const mentions = db.prepare('SELECT principal_id FROM comment_mention WHERE comment_id = ? ORDER BY principal_id ASC').all(row.id) as Array<{ principal_id: string }>;
  return {
    id: row.id,
    taskId: row.task_id,
    parentCommentId: row.parent_comment_id,
    body: row.deleted_at === null ? row.body : '',
    kind: row.kind,
    createdBy: row.created_by,
    authorName: author?.name ?? row.created_by,
    mentionPrincipalIds: mentions.map((m) => m.principal_id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    editedAt: row.edited_at,
    deleted: row.deleted_at !== null,
    version: row.version,
    replies: [],
  };
}

export function createComment(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; actorId: string; body: string; parentCommentId?: string | null; mentions?: string[] },
): CommentApiItem {
  return db.transaction(() => {
    const { project, workspaceId } = requireReadableTask(db, input.taskId, input.actorId);
    if (workspaceId !== input.workspaceId) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, project, input.actorId)) throw new PermissionDeniedError('comment.create.forbidden');

    const text = normalizeBody(input.body);
    let parentId: string | null = null;
    if (input.parentCommentId !== undefined && input.parentCommentId !== null) {
      const parent = db.prepare('SELECT * FROM comment WHERE id = ?').get(input.parentCommentId) as CommentTableRow | undefined;
      if (!parent || parent.task_id !== input.taskId || parent.parent_comment_id !== null || parent.deleted_at !== null) {
        throw new ValidationError('invalid_parent_comment');
      }
      parentId = parent.id;
    }

    const mentionIds = parseMentionIds(text, input.mentions);
    validateMentionTargets(db, workspaceId, project, mentionIds);

    const now = new Date().toISOString();
    const id = `cm_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    db.prepare(
      `INSERT INTO comment (id, workspace_id, task_id, parent_comment_id, body, kind, created_by, created_at, updated_at, version)
       VALUES (?, ?, ?, ?, ?, 'user', ?, ?, ?, 1)`,
    ).run(id, workspaceId, input.taskId, parentId, text, input.actorId, now, now);
    syncMentions(db, id, mentionIds, now);

    // 评论作者自动关注任务（不覆盖已有订阅事件配置）
    db.prepare('INSERT OR IGNORE INTO task_participant (task_id, principal_id, role, events_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(input.taskId, input.actorId, 'watcher', DEFAULT_EVENTS_JSON, now);

    writeCommentAudit(db, {
      workspaceId, taskId: input.taskId, commentId: id, actorId: input.actorId, action: 'comment.created', now,
      payload: { parentCommentId: parentId, mentionPrincipalIds: mentionIds },
    });
    emitCommentNotifications(db, {
      workspaceId, taskId: input.taskId, commentId: id, parentCommentId: parentId, actorId: input.actorId,
      mentionPrincipalIds: mentionIds, bodyText: text, nowIso: now,
    });

    const row = db.prepare('SELECT * FROM comment WHERE id = ?').get(id) as CommentTableRow;
    return toItem(db, row);
  })();
}

export function editComment(
  db: Database.Database,
  input: { commentId: string; taskId: string; actorId: string; body: string; expectedVersion: number; mentions?: string[] },
): CommentApiItem {
  return db.transaction(() => {
    const { project, workspaceId } = requireReadableTask(db, input.taskId, input.actorId);
    const row = getCommentRow(db, input.commentId, input.taskId);
    if (row.deleted_at !== null) throw new GuardRejectedError('comment_already_deleted');
    if (row.created_by !== input.actorId) throw new PermissionDeniedError('comment.edit.forbidden');
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.commentId);

    const text = normalizeBody(input.body);
    const mentionIds = parseMentionIds(text, input.mentions);
    validateMentionTargets(db, workspaceId, project, mentionIds);

    const now = new Date().toISOString();
    db.prepare('INSERT INTO comment_revision (id, comment_id, body, edited_by, edited_at, revision_no) VALUES (?, ?, ?, ?, ?, ?)')
      .run(randomUUID(), row.id, row.body, input.actorId, now, row.version);
    const updated = db.prepare(
      'UPDATE comment SET body = ?, edited_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?',
    ).run(text, now, now, row.id, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(row.id);
    syncMentions(db, row.id, mentionIds, now);

    writeCommentAudit(db, {
      workspaceId, taskId: input.taskId, commentId: row.id, actorId: input.actorId, action: 'comment.edited', now,
      payload: { parentCommentId: row.parent_comment_id, revisionNo: row.version, mentionPrincipalIds: mentionIds },
    });

    const fresh = db.prepare('SELECT * FROM comment WHERE id = ?').get(row.id) as CommentTableRow;
    return toItem(db, fresh);
  })();
}

export function deleteComment(
  db: Database.Database,
  input: { commentId: string; taskId: string; actorId: string; expectedVersion: number },
): CommentApiItem {
  return db.transaction(() => {
    const { project, workspaceId } = requireReadableTask(db, input.taskId, input.actorId);
    const row = getCommentRow(db, input.commentId, input.taskId);
    if (row.deleted_at !== null) return toItem(db, row);
    if (row.created_by !== input.actorId && !canManageProject(db, project, input.actorId)) {
      throw new PermissionDeniedError('comment.delete.forbidden');
    }
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.commentId);

    const now = new Date().toISOString();
    const updated = db.prepare('UPDATE comment SET deleted_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?')
      .run(now, now, row.id, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(row.id);

    writeCommentAudit(db, {
      workspaceId, taskId: input.taskId, commentId: row.id, actorId: input.actorId, action: 'comment.deleted', now,
      payload: { parentCommentId: row.parent_comment_id },
    });

    const fresh = db.prepare('SELECT * FROM comment WHERE id = ?').get(row.id) as CommentTableRow;
    return toItem(db, fresh);
  })();
}

export function listCommentsTree(
  db: Database.Database,
  input: { taskId: string; actorId: string },
): CommentApiItem[] {
  requireReadableTask(db, input.taskId, input.actorId);
  const rows = db.prepare('SELECT * FROM comment WHERE task_id = ? ORDER BY created_at ASC, rowid ASC').all(input.taskId) as CommentTableRow[];
  const top: CommentApiItem[] = [];
  const byId = new Map<string, CommentApiItem>();
  for (const r of rows) {
    if (r.parent_comment_id === null) {
      const item = toItem(db, r);
      byId.set(r.id, item);
      top.push(item);
    }
  }
  for (const r of rows) {
    if (r.parent_comment_id !== null) {
      const parent = byId.get(r.parent_comment_id);
      if (parent) parent.replies.push(toItem(db, r));
    }
  }
  return top;
}

export function getCommentHistory(
  db: Database.Database,
  input: { commentId: string; taskId: string; actorId: string },
): {
  revisions: Array<{ body: string; editedBy: string; editedAt: string; revisionNo: number }>;
  current: { body: string; version: number; editedAt: string | null; updatedAt: string };
} {
  requireReadableTask(db, input.taskId, input.actorId);
  const row = getCommentRow(db, input.commentId, input.taskId);
  const rows = db.prepare('SELECT body, edited_by, edited_at, revision_no FROM comment_revision WHERE comment_id = ? ORDER BY revision_no ASC, rowid ASC')
    .all(row.id) as Array<{ body: string; edited_by: string; edited_at: string; revision_no: number }>;
  return {
    revisions: rows.map((r) => ({ body: r.body, editedBy: r.edited_by, editedAt: r.edited_at, revisionNo: r.revision_no })),
    current: {
      body: row.deleted_at === null ? row.body : '',
      version: row.version,
      editedAt: row.edited_at,
      updatedAt: row.updated_at,
    },
  };
}

function normalizeEvents(events?: string[]): string[] | undefined {
  if (events === undefined) return undefined;
  if (!Array.isArray(events) || events.length === 0) throw new ValidationError('invalid_subscription_events');
  const out: string[] = [];
  for (const e of events) {
    if (typeof e !== 'string' || !(SUBSCRIPTION_EVENTS as readonly string[]).includes(e)) {
      throw new ValidationError('invalid_subscription_events');
    }
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

export function setWatcher(
  db: Database.Database,
  input: { taskId: string; actorId: string; events?: string[]; watching: boolean },
): { watching: boolean; events: string[] } {
  return db.transaction(() => {
    requireReadableTask(db, input.taskId, input.actorId);
    const now = new Date().toISOString();
    if (!input.watching) {
      db.prepare("DELETE FROM task_participant WHERE task_id = ? AND principal_id = ? AND role = 'watcher'").run(input.taskId, input.actorId);
      db.prepare(
        'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(randomUUID(), getVisibleTaskContext(db, input.taskId, input.actorId)!.row.workspace_id, input.actorId, 'user', 'task.watcher.removed', 'task', input.taskId, '{}', now);
      return { watching: false, events: [] };
    }

    const requested = normalizeEvents(input.events);
    const existing = db.prepare("SELECT events_json FROM task_participant WHERE task_id = ? AND principal_id = ? AND role = 'watcher'")
      .get(input.taskId, input.actorId) as { events_json: string } | undefined;
    const effectiveEventsJson = requested
      ? JSON.stringify(requested)
      : (existing?.events_json ?? DEFAULT_EVENTS_JSON);

    db.prepare(
      `INSERT INTO task_participant (task_id, principal_id, role, events_json, created_at) VALUES (?, ?, 'watcher', ?, ?)
       ON CONFLICT(task_id, principal_id, role) DO UPDATE SET events_json = excluded.events_json`,
    ).run(input.taskId, input.actorId, effectiveEventsJson, now);

    const workspaceId = getVisibleTaskContext(db, input.taskId, input.actorId)!.row.workspace_id;
    db.prepare(
      'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(randomUUID(), workspaceId, input.actorId, 'user', 'task.watcher.added', 'task', input.taskId, JSON.stringify({ events: JSON.parse(effectiveEventsJson) }), now);

    return { watching: true, events: JSON.parse(effectiveEventsJson) as string[] };
  })();
}

export function listWatchers(
  db: Database.Database,
  input: { taskId: string; actorId: string },
): { watchers: Array<{ principalId: string; name: string; events: string[] }>; isWatching: boolean } {
  requireReadableTask(db, input.taskId, input.actorId);
  const rows = db.prepare(
    `SELECT tp.principal_id, tp.events_json, p.name
     FROM task_participant tp LEFT JOIN principal p ON p.id = tp.principal_id
     WHERE tp.task_id = ? AND tp.role = 'watcher'
     ORDER BY tp.created_at ASC, tp.principal_id ASC`,
  ).all(input.taskId) as Array<{ principal_id: string; events_json: string; name: string | null }>;
  const watchers = rows.map((r) => ({
    principalId: r.principal_id,
    name: r.name ?? r.principal_id,
    events: JSON.parse(r.events_json || '[]') as string[],
  }));
  return { watchers, isWatching: watchers.some((w) => w.principalId === input.actorId) };
}

function maskValue(value: unknown, sensitive: boolean): unknown {
  if (sensitive) return value === null || value === undefined ? value : '***';
  return value;
}

export function listTaskActivity(
  db: Database.Database,
  input: { taskId: string; actorId: string },
): Array<{ id: string; taskId: string; kind: string; actorId: string | null; createdAt: string; payload: Record<string, unknown> }> {
  const { project, workspaceId } = requireReadableTask(db, input.taskId, input.actorId);
  void project;
  const sensitiveFieldIds = new Set<string>();
  const fieldRows = db.prepare('SELECT id, settings_json FROM field_def WHERE workspace_id = ?').all(workspaceId) as Array<{ id: string; settings_json: string }>;
  for (const f of fieldRows) {
    try {
      const settings = JSON.parse(f.settings_json || '{}') as Record<string, unknown>;
      if (settings.sensitive === true) sensitiveFieldIds.add(f.id);
    } catch {
      // ignore malformed settings
    }
  }
  const isSensitiveKey = (key: string) => sensitiveFieldIds.has(key) || /password|secret|token|credential|privatekey/i.test(key);

  const maskMap = (map: unknown): unknown => {
    if (!map || typeof map !== 'object' || Array.isArray(map)) return map;
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(map as Record<string, unknown>)) {
      out[key] = maskValue(value, isSensitiveKey(key));
    }
    return out;
  };

  const rows = db.prepare('SELECT id, task_id, kind, payload_json, created_at FROM activity WHERE task_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(input.taskId) as Array<{ id: string; task_id: string; kind: string; payload_json: string; created_at: string }>;
  return rows.map((r) => {
    let payload: Record<string, unknown> = {};
    try {
      payload = JSON.parse(r.payload_json || '{}') as Record<string, unknown>;
    } catch {
      payload = {};
    }
    const maskedPayload: Record<string, unknown> = { ...payload };
    if ('before' in maskedPayload) maskedPayload.before = maskMap(maskedPayload.before);
    if ('after' in maskedPayload) maskedPayload.after = maskMap(maskedPayload.after);
    for (const key of Object.keys(maskedPayload)) {
      if (key !== 'before' && key !== 'after' && key !== 'actorId' && isSensitiveKey(key)) {
        maskedPayload[key] = maskValue(maskedPayload[key], true);
      }
    }
    return {
      id: r.id,
      taskId: r.task_id,
      kind: r.kind,
      actorId: typeof payload.actorId === 'string' ? payload.actorId : null,
      createdAt: r.created_at,
      payload: maskedPayload,
    };
  });
}
