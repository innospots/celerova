import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import { NotificationNotFoundError, ValidationError } from './errors';
import { canReadProject, getProjectById, getWorkspaceRole } from './organization-store';

function getPrincipalNameOrId(db: Database.Database, principalId: string): string {
  const row = db.prepare('SELECT name FROM principal WHERE id = ?').get(principalId) as { name: string } | undefined;
  return row?.name ?? principalId;
}

export const NOTIFICATION_KINDS = ['mention', 'feedback', 'review', 'overdue_blocked', 'failure'] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

const KIND_LABELS: Record<NotificationKind, string> = {
  mention: '提及',
  feedback: '待反馈',
  review: '待审核',
  overdue_blocked: '逾期/阻塞',
  failure: '失败/异常',
};

export interface NotificationRecord {
  id: string;
  workspaceId: string;
  recipientId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  taskId: string | null;
  actorId: string | null;
  dedupeKey: string;
  aggregateCount: number;
  readAt: string | null;
  snoozedUntil: string | null;
  lastEventAt: string;
  createdAt: string;
  updatedAt: string;
}

interface NotificationTableRow {
  id: string;
  workspace_id: string;
  recipient_id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  task_id: string | null;
  actor_id: string | null;
  dedupe_key: string;
  aggregate_count: number;
  read_at: string | null;
  snoozed_until: string | null;
  last_event_at: string;
  created_at: string;
  updated_at: string;
}

export interface NotificationCounts {
  all: { total: number; unread: number };
  byCategory: Record<NotificationKind, { total: number; unread: number }>;
}

function rowToRecord(row: NotificationTableRow): NotificationRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    recipientId: row.recipient_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    taskId: row.task_id,
    actorId: row.actor_id,
    dedupeKey: row.dedupe_key,
    aggregateCount: row.aggregate_count,
    readAt: row.read_at,
    snoozedUntil: row.snoozed_until,
    lastEventAt: row.last_event_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function notificationToApi(record: NotificationRecord): Record<string, unknown> {
  return { ...record, read: record.readAt !== null };
}

export function kindLabel(kind: string): string {
  return KIND_LABELS[kind as NotificationKind] ?? kind;
}

export function isNotificationEnabled(db: Database.Database, workspaceId: string, principalId: string, kind: NotificationKind): boolean {
  const row = db.prepare('SELECT enabled FROM notification_preference WHERE workspace_id = ? AND principal_id = ? AND kind = ?')
    .get(workspaceId, principalId, kind) as { enabled: number } | undefined;
  return row ? row.enabled === 1 : true;
}

function recipientCanReceiveTask(db: Database.Database, workspaceId: string, recipientId: string, taskId: string | null | undefined): boolean {
  if (!getWorkspaceRole(db, recipientId, workspaceId)) return false;
  if (!taskId) return true;
  const task = db.prepare('SELECT project_id, workspace_id, archived_at FROM task WHERE id = ?').get(taskId) as
    | { project_id: string; workspace_id: string; archived_at: string | null }
    | undefined;
  if (!task || task.workspace_id !== workspaceId || task.archived_at !== null) return false;
  const project = getProjectById(db, task.project_id);
  if (!project || project.status !== 'active' || !canReadProject(db, project, recipientId)) return false;
  return true;
}

function watcherAllowsTaskEvent(db: Database.Database, taskId: string, recipientId: string, taskEventKey: string): boolean {
  const row = db.prepare("SELECT events_json FROM task_participant WHERE task_id = ? AND principal_id = ? AND role = 'watcher'")
    .get(taskId, recipientId) as { events_json: string } | undefined;
  if (!row) return true; // 未关注者只受全局偏好约束
  try {
    const events = JSON.parse(row.events_json || '[]') as unknown;
    return Array.isArray(events) && events.includes(taskEventKey);
  } catch {
    return false;
  }
}

export function emitNotification(
  db: Database.Database,
  input: {
    workspaceId: string;
    recipientId: string;
    kind: NotificationKind;
    title: string;
    body?: string;
    taskId?: string | null;
    actorId?: string | null;
    dedupeKey?: string;
    mode?: 'event' | 'scan';
    taskEventKey?: string;
    skipSelf?: boolean;
    nowIso?: string;
  },
): { record: NotificationRecord | null; emitted: boolean } {
  if (!(NOTIFICATION_KINDS as readonly string[]).includes(input.kind)) return { record: null, emitted: false };
  const skipSelf = input.skipSelf ?? (input.mode !== 'scan');
  if (skipSelf && input.actorId && input.actorId === input.recipientId) return { record: null, emitted: false };
  if (!recipientCanReceiveTask(db, input.workspaceId, input.recipientId, input.taskId)) return { record: null, emitted: false };
  if (!isNotificationEnabled(db, input.workspaceId, input.recipientId, input.kind)) return { record: null, emitted: false };
  if (input.taskEventKey && input.taskId && !watcherAllowsTaskEvent(db, input.taskId, input.recipientId, input.taskEventKey)) {
    return { record: null, emitted: false };
  }

  const now = input.nowIso ?? new Date().toISOString();
  const dedupeKey = input.dedupeKey ?? `${input.kind}:${input.taskId ?? 'global'}`;
  const body = (input.body ?? '').slice(0, 300);
  const taskId = input.taskId ?? null;
  const actorId = input.actorId ?? null;

  const existing = db.prepare('SELECT * FROM notification WHERE recipient_id = ? AND dedupe_key = ?')
    .get(input.recipientId, dedupeKey) as NotificationTableRow | undefined;

  if (!existing) {
    const id = `nt_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    db.prepare(
      `INSERT INTO notification (id, workspace_id, recipient_id, kind, title, body, task_id, actor_id, dedupe_key, aggregate_count, read_at, snoozed_until, last_event_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, NULL, NULL, ?, ?, ?)`,
    ).run(id, input.workspaceId, input.recipientId, input.kind, input.title, body, taskId, actorId, dedupeKey, now, now, now);
    return { record: rowToRecord(db.prepare('SELECT * FROM notification WHERE id = ?').get(id) as NotificationTableRow), emitted: true };
  }

  if (input.mode === 'scan') {
    db.prepare('UPDATE notification SET title = ?, body = ?, updated_at = ? WHERE id = ?').run(input.title, body, now, existing.id);
  } else {
    db.prepare(
      `UPDATE notification SET title = ?, body = ?, actor_id = ?, aggregate_count = aggregate_count + 1, read_at = NULL, last_event_at = ?, updated_at = ? WHERE id = ?`,
    ).run(input.title, body, actorId, now, now, existing.id);
  }
  return { record: rowToRecord(db.prepare('SELECT * FROM notification WHERE id = ?').get(existing.id) as NotificationTableRow), emitted: true };
}

export function emitCommentNotifications(
  db: Database.Database,
  input: {
    workspaceId: string; taskId: string; commentId: string; parentCommentId?: string | null;
    actorId: string; mentionPrincipalIds: string[]; bodyText: string; nowIso?: string;
  },
): void {
  const task = db.prepare('SELECT title FROM task WHERE id = ?').get(input.taskId) as { title: string } | undefined;
  if (!task) return;
  const actorName = getPrincipalNameOrId(db, input.actorId);
  const now = input.nowIso;
  const mentionSucceeded = new Set<string>();

  for (const mid of input.mentionPrincipalIds) {
    if (mentionSucceeded.has(mid)) continue;
    const r = emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: mid, kind: 'mention',
      title: `${actorName} 在评论中提及了你：${task.title}`,
      body: input.bodyText, taskId: input.taskId, actorId: input.actorId,
      dedupeKey: `mention:${input.taskId}`, taskEventKey: 'mention', nowIso: now,
    });
    if (r.emitted) mentionSucceeded.add(mid);
  }
  const baseHandled = mentionSucceeded;

  // 父评论作者回复反馈（不传 taskEventKey，父作者非关注者也收回复）
  let parentAuthor: string | null = null;
  if (input.parentCommentId) {
    const p = db.prepare('SELECT created_by FROM comment WHERE id = ?').get(input.parentCommentId) as { created_by: string } | undefined;
    parentAuthor = p?.created_by ?? null;
  }
  const replyHandled = new Set<string>();
  if (parentAuthor && parentAuthor !== input.actorId && !baseHandled.has(parentAuthor)) {
    emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: parentAuthor, kind: 'feedback',
      title: `${actorName} 回复了你的评论：${task.title}`,
      body: input.bodyText, taskId: input.taskId, actorId: input.actorId,
      dedupeKey: `feedback:${input.taskId}`, nowIso: now,
    });
    replyHandled.add(parentAuthor);
  }

  const watchers = db.prepare("SELECT principal_id FROM task_participant WHERE task_id = ? AND role = 'watcher'")
    .all(input.taskId) as Array<{ principal_id: string }>;
  for (const w of watchers) {
    if (w.principal_id === input.actorId || baseHandled.has(w.principal_id) || replyHandled.has(w.principal_id)) continue;
    emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: w.principal_id, kind: 'feedback',
      title: `${actorName} 评论了任务：${task.title}`,
      body: input.bodyText, taskId: input.taskId, actorId: input.actorId,
      dedupeKey: `feedback:${input.taskId}`, taskEventKey: 'comment', nowIso: now,
    });
  }
}

export function emitTaskAssignmentNotifications(
  db: Database.Database,
  input: {
    workspaceId: string; taskId: string; title: string;
    oldOwnerId: string | null; newOwnerId: string | null;
    oldExecutorId: string | null; newExecutorId: string | null;
    actorId: string; nowIso?: string;
  },
): void {
  const targets = new Set<string>();
  if (input.newOwnerId && input.newOwnerId !== input.oldOwnerId) targets.add(input.newOwnerId);
  if (input.newExecutorId && input.newExecutorId !== input.oldExecutorId) targets.add(input.newExecutorId);
  for (const t of targets) {
    emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: t, kind: 'feedback',
      title: `指派给你处理：${input.title}`, taskId: input.taskId, actorId: input.actorId,
      dedupeKey: `assignment:${input.taskId}`, nowIso: input.nowIso,
    });
  }
}

export function emitTaskStatusNotifications(
  db: Database.Database,
  input: {
    workspaceId: string; taskId: string; title: string; ownerId: string | null; executorId: string | null;
    targetCategory: string; fromStatusId: string; toStatusId: string; actorId: string; nowIso?: string;
  },
): void {
  const notified = new Set<string>([input.actorId]);
  if (input.targetCategory === 'review' && input.ownerId) {
    const r = emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: input.ownerId, kind: 'review',
      title: `待审核任务：${input.title}`, body: `状态变更为 ${input.toStatusId}`, taskId: input.taskId, actorId: input.actorId,
      dedupeKey: `review:${input.taskId}`, nowIso: input.nowIso,
    });
    if (r.emitted) notified.add(input.ownerId);
  }
  if (input.targetCategory === 'blocked') {
    for (const t of [...new Set([input.ownerId, input.executorId].filter((x): x is string => Boolean(x)))]) {
      const r = emitNotification(db, {
        workspaceId: input.workspaceId, recipientId: t, kind: 'overdue_blocked',
        title: `任务被标记阻塞：${input.title}`, body: `状态变更为 ${input.toStatusId}`, taskId: input.taskId, actorId: input.actorId,
        dedupeKey: `blocked:${input.taskId}`, nowIso: input.nowIso,
      });
      if (r.emitted) notified.add(t);
    }
  }

  const statusWatchers = db.prepare("SELECT principal_id FROM task_participant WHERE task_id = ? AND role = 'watcher'")
    .all(input.taskId) as Array<{ principal_id: string }>;
  for (const w of statusWatchers) {
    if (notified.has(w.principal_id)) continue;
    emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: w.principal_id, kind: 'feedback',
      title: `任务状态更新：${input.title}`, body: `状态从 ${input.fromStatusId} 变为 ${input.toStatusId}`, taskId: input.taskId, actorId: input.actorId,
      dedupeKey: `status:${input.taskId}`, taskEventKey: 'status', nowIso: input.nowIso,
    });
  }
}

export function getNotificationPreferences(
  db: Database.Database,
  workspaceId: string,
  principalId: string,
): Record<NotificationKind, boolean> {
  const prefs: Record<NotificationKind, boolean> = {
    mention: true, feedback: true, review: true, overdue_blocked: true, failure: true,
  };
  const rows = db.prepare('SELECT kind, enabled FROM notification_preference WHERE workspace_id = ? AND principal_id = ?')
    .all(workspaceId, principalId) as Array<{ kind: NotificationKind; enabled: number }>;
  for (const r of rows) {
    if ((NOTIFICATION_KINDS as readonly string[]).includes(r.kind)) prefs[r.kind] = r.enabled === 1;
  }
  return prefs;
}

export function updateNotificationPreferences(
  db: Database.Database,
  input: { workspaceId: string; principalId: string; preferences: Partial<Record<NotificationKind, boolean>> },
): Record<NotificationKind, boolean> {
  const prefs = input.preferences;
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) throw new ValidationError('invalid_notification_preferences');
  for (const [k, v] of Object.entries(prefs)) {
    if (!(NOTIFICATION_KINDS as readonly string[]).includes(k) || typeof v !== 'boolean') {
      throw new ValidationError('invalid_notification_preferences');
    }
  }
  const now = new Date().toISOString();
  const stmt = db.prepare(
    `INSERT INTO notification_preference (workspace_id, principal_id, kind, enabled, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(workspace_id, principal_id, kind) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`,
  );
  for (const [k, v] of Object.entries(prefs)) stmt.run(input.workspaceId, input.principalId, k, v ? 1 : 0, now);

  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.principalId, 'user', 'notification.preference.updated', 'principal', input.principalId, JSON.stringify(prefs), now);

  return getNotificationPreferences(db, input.workspaceId, input.principalId);
}

export function syncOverdueNotifications(
  db: Database.Database,
  workspaceId: string,
  recipientId: string,
  todayDay: string,
  nowIso: string,
): void {
  if (!isNotificationEnabled(db, workspaceId, recipientId, 'overdue_blocked')) return;
  const rows = db.prepare(
    `SELECT id, title, due_day FROM task
     WHERE workspace_id = ? AND (owner_id = ? OR assignee_id = ?)
       AND archived_at IS NULL AND status_category NOT IN ('done', 'canceled')
       AND due_day IS NOT NULL AND due_day < ?
     ORDER BY id ASC`,
  ).all(workspaceId, recipientId, recipientId, todayDay) as Array<{ id: string; title: string; due_day: string }>;
  for (const t of rows) {
    emitNotification(db, {
      workspaceId, recipientId, kind: 'overdue_blocked',
      title: `逾期任务提醒：${t.title}`, body: `截止日期 ${t.due_day} 已过`, taskId: t.id,
      dedupeKey: `overdue:${t.id}`, mode: 'scan', nowIso,
    });
  }
}

function todayInShanghai(nowIso: string): string {
  return new Date(nowIso).toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
}

export function listNotifications(
  db: Database.Database,
  opts: { workspaceId: string; recipientId: string; category?: string; unreadOnly?: boolean; includeSnoozed?: boolean; nowIso?: string; todayDay?: string },
): { notifications: NotificationRecord[]; counts: NotificationCounts } {
  const nowIso = opts.nowIso ?? new Date().toISOString();
  const todayDay = opts.todayDay ?? todayInShanghai(nowIso);
  syncOverdueNotifications(db, opts.workspaceId, opts.recipientId, todayDay, nowIso);

  const rows = db.prepare('SELECT * FROM notification WHERE workspace_id = ? AND recipient_id = ? ORDER BY last_event_at DESC, id DESC')
    .all(opts.workspaceId, opts.recipientId) as NotificationTableRow[];
  const visible = opts.includeSnoozed
    ? rows.map(rowToRecord)
    : rows.filter((r) => r.snoozed_until === null || r.snoozed_until <= nowIso).map(rowToRecord);

  const byCategory = {} as Record<NotificationKind, { total: number; unread: number }>;
  for (const k of NOTIFICATION_KINDS) byCategory[k] = { total: 0, unread: 0 };
  let unreadAll = 0;
  for (const r of visible) {
    byCategory[r.kind].total += 1;
    if (!r.readAt) {
      byCategory[r.kind].unread += 1;
      unreadAll += 1;
    }
  }
  const counts: NotificationCounts = {
    all: { total: visible.length, unread: unreadAll },
    byCategory,
  };

  const filtered = visible.filter((r) => {
    if (opts.category && opts.category !== 'all' && r.kind !== opts.category) return false;
    if (opts.unreadOnly && r.readAt !== null) return false;
    return true;
  });
  return { notifications: filtered, counts };
}

function computeSnoozeUntil(input: { snoozePreset?: string; snoozedUntil?: string; nowMs: number }): string {
  if (input.snoozedUntil !== undefined) {
    const t = Date.parse(input.snoozedUntil);
    if (!Number.isFinite(t) || t <= input.nowMs) throw new ValidationError('invalid_snooze_until');
    return new Date(t).toISOString();
  }
  const preset = input.snoozePreset ?? '1h';
  if (preset === '1h') return new Date(input.nowMs + 3_600_000).toISOString();
  if (preset === 'nextWeek') return new Date(input.nowMs + 7 * 86_400_000).toISOString();
  if (preset === 'tomorrow') {
    // Asia/Shanghai 次日 09:00（UTC+8 固定无夏令时）
    const sh = new Date(input.nowMs + 8 * 3_600_000);
    const y = sh.getUTCFullYear();
    const m = sh.getUTCMonth();
    const d = sh.getUTCDate();
    return new Date(Date.UTC(y, m, d + 1, 1, 0, 0)).toISOString();
  }
  throw new ValidationError('invalid_snooze_preset');
}

export function updateNotificationAction(
  db: Database.Database,
  input: { id: string; recipientId: string; action: 'read' | 'unread' | 'snooze'; snoozePreset?: string; snoozedUntil?: string; nowIso?: string },
): NotificationRecord {
  const row = db.prepare('SELECT * FROM notification WHERE id = ? AND recipient_id = ?').get(input.id, input.recipientId) as NotificationTableRow | undefined;
  if (!row) throw new NotificationNotFoundError(input.id);
  const now = input.nowIso ?? new Date().toISOString();

  if (input.action === 'read') {
    db.prepare('UPDATE notification SET read_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
  } else if (input.action === 'unread') {
    db.prepare('UPDATE notification SET read_at = NULL, updated_at = ? WHERE id = ?').run(now, row.id);
  } else if (input.action === 'snooze') {
    const until = computeSnoozeUntil({ snoozePreset: input.snoozePreset, snoozedUntil: input.snoozedUntil, nowMs: Date.parse(now) });
    db.prepare('UPDATE notification SET snoozed_until = ?, updated_at = ? WHERE id = ?').run(until, now, row.id);
  } else {
    throw new ValidationError('invalid_notification_action');
  }
  return rowToRecord(db.prepare('SELECT * FROM notification WHERE id = ?').get(row.id) as NotificationTableRow);
}

export function markNotificationsRead(
  db: Database.Database,
  input: { workspaceId: string; recipientId: string; ids?: string[]; all?: boolean; category?: string; nowIso?: string },
): number {
  if (input.ids === undefined && !input.all && !input.category) throw new ValidationError('invalid_read_scope');
  const now = input.nowIso ?? new Date().toISOString();
  const params: unknown[] = [now, now, input.workspaceId, input.recipientId];
  let extra = '';
  if (input.ids !== undefined) {
    if (!Array.isArray(input.ids)) throw new ValidationError('invalid_notification_ids');
    if (input.ids.length === 0) return 0;
    extra += ` AND id IN (${input.ids.map(() => '?').join(', ')})`;
    params.push(...input.ids);
  } else if (!input.all && input.category && input.category !== 'all') {
    extra += ' AND kind = ?';
    params.push(input.category);
  }
  const res = db.prepare(`UPDATE notification SET read_at = ?, updated_at = ? WHERE workspace_id = ? AND recipient_id = ? AND read_at IS NULL ${extra}`).run(...params);
  return Number(res.changes);
}
