import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import type { Row } from '../../shared/prototype-state.js'
import { asRecord, booleanValue, optionalString } from '../../shared/domain.js'
import { invalid, notFound } from '../../shared/errors.js'
import {
  notificationCounts,
  notificationToApi,
} from '../../shared/serializers.js'

const NOTIFICATION_KINDS = ['mention', 'feedback', 'review', 'overdue_blocked', 'failure'] as const

const DEFAULT_PREFERENCES: Record<string, boolean> = {
  mention: true,
  feedback: true,
  review: true,
  overdue_blocked: true,
  failure: true,
}

const REFERENCE_NOW = '2027-01-02T01:00:00.000Z'
const TOMORROW_MILLISECONDS = 86_400_000

export class NotificationStore {
  constructor(private readonly store: PrototypeStore) {}

  private visibleRows(actorId: string, includeSnoozed: boolean): Row[] {
    return this.store.db.notification
      .filter((row) => row.recipient_id === actorId)
      .filter(
        (row) =>
          includeSnoozed ||
          typeof row.snoozed_until !== 'string' ||
          row.snoozed_until <= REFERENCE_NOW,
      )
      .sort((left, right) => String(right.last_event_at).localeCompare(String(left.last_event_at)))
  }

  list(actorId: string, query: Record<string, unknown>): Record<string, unknown> {
    const kind = optionalString(query.kind) ?? optionalString(query.category)
    const onlyUnread =
      booleanValue(query.unread, false) ||
      booleanValue(query.unreadOnly, false) ||
      query.status === 'unread' ||
      query.filter === 'unread'
    const onlyRead = query.status === 'read' || query.filter === 'read'
    const includeSnoozed =
      booleanValue(query.includeSnoozed, false) ||
      booleanValue(query.snoozed, false) ||
      query.filter === 'snoozed'
    const search = optionalString(query.search)?.toLowerCase()
    const visible = this.visibleRows(actorId, includeSnoozed)
    const rows = visible
      .filter((row) => !kind || kind === 'all' || row.kind === kind)
      .filter((row) => !onlyUnread || !row.read_at)
      .filter((row) => !onlyRead || Boolean(row.read_at))
      .filter(
        (row) =>
          !search ||
          `${String(row.title)} ${String(row.body)}`.toLowerCase().includes(search),
      )
    const limit = Math.max(1, Math.min(200, Math.trunc(Number(query.limit ?? 50))))
    const offset = Math.max(0, Math.trunc(Number(query.offset ?? 0)))
    const page = rows.slice(offset, offset + limit).map(notificationToApi)
    return {
      notifications: page,
      rows: page,
      total: rows.length,
      rowCount: rows.length,
      limit,
      offset,
      nextCursor: offset + limit < rows.length ? String(offset + limit) : null,
      counts: notificationCounts(this.store, actorId, visible),
    }
  }

  preferences(actorId: string): Record<string, unknown> {
    const preferences = { ...DEFAULT_PREFERENCES }
    for (const row of this.store.db.notification_preference) {
      if (row.recipient_id !== actorId) continue
      if (typeof row.key === 'string') {
        preferences[row.key] = booleanValue(row.enabled, true)
      } else if (typeof row.preferences_json === 'string') {
        Object.assign(preferences, JSON.parse(row.preferences_json))
      }
    }
    const configured = this.store.config.notificationPreferences.find(
      (row) => row.recipient_id === actorId,
    )
    if (configured && typeof configured.preferences_json === 'string') {
      Object.assign(preferences, JSON.parse(configured.preferences_json))
    }
    return { preferences }
  }

  updatePreferences(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const raw = asRecord(body.preferences ?? body)
    const next = { ...(this.preferences(actorId).preferences as Record<string, boolean>) }
    for (const [key, value] of Object.entries(raw)) {
      if (key === 'preferences') continue
      if (!(NOTIFICATION_KINDS as readonly string[]).includes(key)) {
        invalid('preferences', `未知通知类型：${key}`)
      }
      if (typeof value !== 'boolean') invalid(key, `${key} 必须是布尔值`)
      next[key] = value
    }
    this.store.config.notificationPreferences = this.store.config.notificationPreferences.filter(
      (row) => row.recipient_id !== actorId,
    )
    this.store.config.notificationPreferences.push({
      recipient_id: actorId,
      preferences_json: JSON.stringify(next),
      updated_at: this.store.now(),
    })
    return { preferences: next }
  }

  update(actorId: string, notificationId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.notification, notificationId)
    if (!row) notFound('通知不存在')
    if (row.recipient_id !== actorId) notFound('通知不存在')
    const timestamp = this.store.now()
    const action = optionalString(body.action)
    const shouldRead =
      action === 'read' ||
      body.read === true ||
      body.unread === false ||
      body.status === 'read' ||
      body.status === 'done'
    const shouldUnread =
      action === 'unread' ||
      body.read === false ||
      body.unread === true ||
      body.status === 'unread'
    if (shouldRead) row.read_at = timestamp
    if (shouldUnread) row.read_at = null
    const until = body.snoozedUntil ?? body.until
    if (
      action === 'unsnooze' ||
      body.snooze === false ||
      body.snooze === null ||
      body.unsnooze === true
    ) {
      row.snoozed_until = null
    } else if (typeof until === 'string' && until) {
      if (!Number.isFinite(Date.parse(until)) || Date.parse(until) <= Date.parse(timestamp)) {
        invalid('snoozedUntil', '稍后处理时间必须晚于当前时间')
      }
      row.snoozed_until = until
    } else if (action === 'snooze' || body.snooze === 'later' || body.snooze === true) {
      const preset = optionalString(body.snoozePreset) ?? '1h'
      const current = Date.parse(timestamp)
      if (preset === '1h') row.snoozed_until = new Date(current + 3_600_000).toISOString()
      else if (preset === 'tomorrow') {
        row.snoozed_until = new Date(current + TOMORROW_MILLISECONDS).toISOString()
      } else if (preset === 'nextWeek') {
        row.snoozed_until = new Date(current + 7 * TOMORROW_MILLISECONDS).toISOString()
      } else {
        invalid('snoozePreset', `不支持的稍后处理时间：${preset}`)
      }
    }
    if (
      action ||
      'read' in body ||
      'unread' in body ||
      'status' in body ||
      'snooze' in body ||
      'snoozedUntil' in body
    ) {
      row.updated_at = timestamp
    }
    row.last_event_at = typeof row.last_event_at === 'string' ? row.last_event_at : timestamp
    return { ok: true, notification: notificationToApi(row) }
  }

  readMany(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const timestamp = this.store.now()
    const ids = Array.isArray(body.ids) ? new Set(body.ids.map(String)) : null
    const category = optionalString(body.category)
    const all = booleanValue(body.all, false)
    if (!all && ids === null && !category) invalid('scope', '必须指定 ids、all 或 category')
    const markUnread = booleanValue(body.unread, false)
    let updated = 0
    for (const row of this.store.db.notification) {
      if (row.recipient_id !== actorId) continue
      if (!all && !ids?.has(String(row.id))) {
        if (!category || category === 'all' || row.kind !== category) continue
      }
      if (markUnread) {
        if (row.read_at) updated += 1
        row.read_at = null
      } else {
        if (!row.read_at) updated += 1
        row.read_at = timestamp
      }
      row.updated_at = timestamp
    }
    return {
      ok: true,
      updated,
      counts: notificationCounts(this.store, actorId, this.visibleRows(actorId, false)),
    }
  }
}
