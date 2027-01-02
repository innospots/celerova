import type { Row } from './prototype-state.js'
import { findById, type PrototypeStore } from './prototype-store.js'
import { invalid, notFound } from './errors.js'

export function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

export function stringValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

export function numberValue(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function booleanValue(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value
  if (value === 1 || value === '1' || value === 'true') return true
  if (value === 0 || value === '0' || value === 'false') return false
  return fallback
}

export function requiredText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') invalid(field, `${field} 不能为空`)
  return value.trim()
}

export function now(store: PrototypeStore): string {
  return store.now()
}

export function actorName(store: PrototypeStore, actorId: string): string {
  return String(findById(store.db.principal, actorId)?.name ?? actorId)
}

export function requireTask(store: PrototypeStore, taskId: unknown): Row {
  const task = findById(store.db.task, taskId)
  if (!task || task.archived_at !== null) notFound('任务不存在')
  return task
}

export function requireProject(store: PrototypeStore, projectId: unknown): Row {
  const project = findById(store.db.project, projectId)
  if (!project) notFound('项目不存在')
  return project
}

export function requireMilestone(store: PrototypeStore, milestoneId: unknown): Row {
  const milestone = findById(store.db.milestone, milestoneId)
  if (!milestone || milestone.archived_at !== null) notFound('里程碑不存在')
  return milestone
}

export function appendActivity(
  store: PrototypeStore,
  taskId: string,
  kind: string,
  actorId: string,
  payload: Record<string, unknown> = {},
): Row {
  const row: Row = {
    id: `act_${store.nextSequence().toString(36).padStart(8, '0')}`,
    task_id: taskId,
    kind,
    payload_json: JSON.stringify({ ...payload, actorId }),
    created_at: store.now(),
  }
  store.db.activity.push(row)
  return row
}

export function paginate<T>(
  items: T[],
  query: Record<string, unknown>,
): { items: T[]; total: number; limit: number; offset: number; nextCursor: string | null } {
  const limit = Math.max(1, Math.min(500, Math.trunc(numberValue(query.limit ?? query.pageSize, 50))))
  const offset = Math.max(0, Math.trunc(numberValue(query.offset, 0)))
  return {
    items: items.slice(offset, offset + limit),
    total: items.length,
    limit,
    offset,
    nextCursor: offset + limit < items.length ? String(offset + limit) : null,
  }
}

export function taskSearchText(store: PrototypeStore, task: Row): string {
  const labelNames = store.db.task_label
    .filter((link) => link.task_id === task.id)
    .map((link) => String(findById(store.db.label, link.label_id)?.name ?? ''))
  const assignee = findById(store.db.principal, task.assignee_id)?.name ?? ''
  return [task.title, task.code, task.description, assignee, ...labelNames].join(' ').toLowerCase()
}

export function projectTaskIds(store: PrototypeStore, projectId: string): string[] {
  return store.db.task
    .filter((task) => task.project_id === projectId && task.archived_at === null)
    .map((task) => String(task.id))
}

export function nextVersion(row: Row): number {
  row.version = Number(row.version ?? 1) + 1
  return row.version
}

export function workspaceMembers(store: PrototypeStore): Row[] {
  return store.db.membership.map((membership) => {
    const principal = findById(store.db.principal, membership.principal_id)
    return {
      id: membership.principal_id,
      principalId: membership.principal_id,
      name: principal?.name ?? membership.principal_id,
      kind: principal?.kind ?? 'user',
      role: membership.role,
    }
  })
}

export function projectMembers(store: PrototypeStore, projectId: string): Row[] {
  return store.db.project_member
    .filter((entry) => entry.project_id === projectId)
    .map((entry) => {
      const principal = findById(store.db.principal, entry.principal_id)
      return {
        ...entry,
        projectId,
        principalId: entry.principal_id,
        id: entry.principal_id,
        name: principal?.name ?? entry.principal_id,
        kind: principal?.kind ?? 'user',
      }
    })
}

export function assertWorkspaceProject(store: PrototypeStore, projectId: unknown): Row {
  const project = requireProject(store, projectId)
  if (project.workspace_id !== store.workspaceId()) notFound('项目不存在')
  return project
}

export function requireTaskLink(store: PrototypeStore, taskId: unknown): Row {
  return requireTask(store, taskId)
}

export function taskCustomData(row: Row): Record<string, unknown> {
  try {
    const parsed = JSON.parse(String(row.data_json ?? '{}')) as unknown
    return asRecord(parsed)
  } catch {
    return {}
  }
}

export function rowId(prefix: string, store: PrototypeStore): string {
  return `${prefix}_${store.nextSequence().toString(36).padStart(8, '0')}`
}
