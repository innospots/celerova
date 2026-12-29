import { ValidationError } from '../store/errors';
import {
  getNotificationPreferences,
  listNotifications,
  markNotificationsRead,
  notificationToApi,
  updateNotificationAction,
  updateNotificationPreferences,
} from '../store/notification-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createNotificationHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const authError = (): HandlerResult | null => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return null;
  };

  const handleListNotifications = (opts?: { category?: string; unreadOnly?: boolean; includeSnoozed?: boolean }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const { notifications, counts } = listNotifications(db, {
        workspaceId, recipientId: actorId,
        category: opts?.category, unreadOnly: opts?.unreadOnly, includeSnoozed: opts?.includeSnoozed,
      });
      return { status: 200, body: { notifications: notifications.map(notificationToApi), counts } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateNotification = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body) || typeof body.action !== 'string') throw new ValidationError('invalid_notification_action');
      const record = updateNotificationAction(db, {
        id, recipientId: actorId,
        action: body.action as 'read' | 'unread' | 'snooze',
        snoozePreset: body.snoozePreset as string | undefined,
        snoozedUntil: body.snoozedUntil as string | undefined,
      });
      return { status: 200, body: { ok: true, notification: notificationToApi(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleMarkRead = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      const updated = markNotificationsRead(db, {
        workspaceId, recipientId: actorId,
        ids: plain.ids as string[] | undefined,
        all: plain.all as boolean | undefined,
        category: plain.category as string | undefined,
      });
      return { status: 200, body: { ok: true, updated } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetPreferences = (): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    return { status: 200, body: { preferences: getNotificationPreferences(db, workspaceId, actorId) } };
  };

  const handleUpdatePreferences = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_notification_preferences');
      const prefs = isPlainObject(body.preferences) ? body.preferences : body;
      const updated = updateNotificationPreferences(db, {
        workspaceId, principalId: actorId,
        preferences: prefs as Parameters<typeof updateNotificationPreferences>[1]['preferences'],
      });
      return { status: 200, body: { preferences: updated } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListNotifications, handleUpdateNotification, handleMarkRead, handleGetPreferences, handleUpdatePreferences };
}
