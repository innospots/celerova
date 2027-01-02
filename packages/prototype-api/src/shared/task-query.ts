import type { Row } from './prototype-state.js'
import type { PrototypeStore } from './prototype-store.js'
import { taskToApi } from './serializers.js'
import { taskSearchText, taskCustomData } from './domain.js'

const GROUP_PATH_SEP = '\u0001'
const EMPTY_GROUP_KEY = '__empty__'

interface FilterNode {
  kind?: string
  op?: string
  fieldId?: string
  value?: unknown
  children?: FilterNode[]
}

interface QuerySpec {
  filter?: FilterNode
  sort?: Array<{ fieldId: string; direction?: 'asc' | 'desc' }>
  groupBy?: string[]
  groupKey?: string
  limit?: number
  offset?: number
  search?: string
  includeArchived?: boolean
}

function addDays(day: string, delta: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (date ?? 1) + delta)).toISOString().slice(0, 10)
}

function dateRange(token: string): { start: string; end: string } | undefined {
  if (!['today', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'].includes(token)) return undefined
  const today = '2027-01-02'
  const weekday = new Date(`${today}T00:00:00.000Z`).getUTCDay()
  const mondayOffset = -((weekday + 6) % 7)
  if (token === 'today') return { start: today, end: today }
  if (token === 'thisWeek') {
    const start = addDays(today, mondayOffset)
    return { start, end: addDays(start, 6) }
  }
  if (token === 'lastWeek') {
    const start = addDays(today, mondayOffset - 7)
    return { start, end: addDays(start, 6) }
  }
  if (token === 'thisMonth') return { start: '2027-01-01', end: '2027-01-31' }
  return { start: '2026-12-01', end: '2026-12-31' }
}

function fieldValue(store: PrototypeStore, task: Row, fieldId: string): unknown {
  const custom = taskCustomData(task)
  switch (fieldId) {
    case 'title':
      return task.title
    case 'description':
      return task.description
    case 'priority':
      return task.priority
    case 'statusCategory':
    case 'status':
      return task.status_category
    case 'statusId':
      return task.status_id
    case 'typeId':
      return task.type_id
    case 'projectId':
      return task.project_id
    case 'assignee':
    case 'assigneeId':
    case 'executorId':
      return task.assignee_id
    case 'ownerId':
      return task.owner_id ?? custom.ownerId
    case 'dueDate':
    case 'dueDay':
      return task.due_day ?? custom.endDate ?? null
    case 'startDate':
    case 'startDay':
      return task.start_day ?? custom.startDate ?? null
    case 'endDate':
      return task.due_day ?? custom.endDate ?? null
    case 'estimate':
      return task.estimate
    case 'createdAt':
      return task.created_at
    case 'updatedAt':
      return task.updated_at
    case 'createdBy':
      return task.created_by
    case 'parentId':
      return task.parent_id
    case 'labelIds':
      return store.db.task_label.filter((link) => link.task_id === task.id).map((link) => String(link.label_id))
    default: {
      if (fieldId in custom) return custom[fieldId]
      const definition = store.db.field_def.find(
        (field) => field.id === fieldId || field.key === fieldId,
      )
      if (definition) {
        return custom[String(definition.id)] ?? custom[String(definition.key)] ?? null
      }
      return custom[fieldId] ?? null
    }
  }
}

function isEmpty(value: unknown): boolean {
  return value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0)
}

function normalizeValue(value: unknown, actorId: string): unknown {
  if (value === 'currentUser') return actorId
  return value
}

function compareScalar(left: unknown, right: unknown): number {
  if (left === right) return 0
  if (left === null || left === undefined) return 1
  if (right === null || right === undefined) return -1
  if (typeof left === 'number' && typeof right === 'number') return left - right
  return String(left).localeCompare(String(right), 'zh-CN')
}

function matchesCondition(store: PrototypeStore, task: Row, node: FilterNode, actorId: string): boolean {
  if (!node.fieldId || !node.op) return true
  const rawValue = fieldValue(store, task, node.fieldId)
  if (node.op === 'empty') return isEmpty(rawValue)
  if (node.op === 'notEmpty') return !isEmpty(rawValue)
  const expected = normalizeValue(node.value, actorId)

  if (Array.isArray(rawValue)) {
    if (node.op === 'eq' || node.op === 'contains') return rawValue.includes(expected)
    if (node.op === 'ne') return !rawValue.includes(expected)
    if (node.op === 'in') return Array.isArray(expected) && rawValue.some((item) => expected.includes(item))
    if (node.op === 'notIn') return !Array.isArray(expected) || !rawValue.some((item) => expected.includes(item))
    return true
  }

  const dateToken = typeof expected === 'string' ? dateRange(expected) : undefined
  if (dateToken) {
    const actual = rawValue === null || rawValue === undefined ? '' : String(rawValue)
    switch (node.op) {
      case 'eq':
        return actual >= dateToken.start && actual <= dateToken.end
      case 'gte':
        return actual >= dateToken.start
      case 'gt':
        return actual > dateToken.end
      case 'lte':
        return actual <= dateToken.end
      case 'lt':
        return actual < dateToken.start
      default:
        return false
    }
  }

  switch (node.op) {
    case 'eq':
      return String(rawValue ?? '') === String(expected ?? '')
    case 'ne':
      return String(rawValue ?? '') !== String(expected ?? '')
    case 'contains':
      return String(rawValue ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase())
    case 'startsWith':
      return String(rawValue ?? '').toLowerCase().startsWith(String(expected ?? '').toLowerCase())
    case 'gt':
      return compareScalar(rawValue, expected) > 0
    case 'gte':
      return compareScalar(rawValue, expected) >= 0
    case 'lt':
      return compareScalar(rawValue, expected) < 0
    case 'lte':
      return compareScalar(rawValue, expected) <= 0
    case 'between':
      return (
        Array.isArray(expected) &&
        expected.length === 2 &&
        compareScalar(rawValue, expected[0]) >= 0 &&
        compareScalar(rawValue, expected[1]) <= 0
      )
    case 'in':
      return Array.isArray(expected) && expected.some((item) => String(item) === String(rawValue ?? ''))
    case 'notIn':
      return !Array.isArray(expected) || !expected.some((item) => String(item) === String(rawValue ?? ''))
    default:
      return false
  }
}

function matchesFilter(store: PrototypeStore, task: Row, node: FilterNode | undefined, actorId: string): boolean {
  if (!node || typeof node !== 'object') return true
  if (node.kind === 'cond') return matchesCondition(store, task, node, actorId)
  if (node.kind !== 'group' || !Array.isArray(node.children) || node.children.length === 0) return true
  return node.op === 'or'
    ? node.children.some((child) => matchesFilter(store, task, child, actorId))
    : node.children.every((child) => matchesFilter(store, task, child, actorId))
}

export function taskSummary(rows: Row[]): Record<string, unknown> {
  const seen = new Map<string, Row>()
  for (const row of rows) seen.set(String(row.id), row)
  const effective = [...seen.values()].filter((row) => row.status_category !== 'canceled')
  const segments: Record<string, number> = {}
  for (const row of effective) {
    const category = String(row.status_category)
    segments[category] = (segments[category] ?? 0) + 1
  }
  const completed = effective.filter((row) => row.status_category === 'done').length
  return {
    total: effective.length,
    completed,
    completionRate: effective.length === 0 ? null : completed / effective.length,
    segments,
  }
}

function estimateTotal(rows: Row[]): number | null {
  const values = rows
    .map((row) => (row.estimate === null || row.estimate === undefined ? null : Number(row.estimate)))
    .filter((value): value is number => value !== null && Number.isFinite(value))
  return values.length === 0 ? null : values.reduce((sum, value) => sum + value, 0)
}

function buildGroups(store: PrototypeStore, rows: Row[], groupBy: string): Array<Record<string, unknown>> {
  if (groupBy === 'labelIds') {
    const groups: Array<Record<string, unknown>> = []
    for (const label of store.db.label.filter((entry) => entry.lifecycle === 'active')) {
      const matching = rows.filter((task) =>
        store.db.task_label.some((link) => link.task_id === task.id && link.label_id === label.id),
      )
      if (matching.length === 0) continue
      groups.push({
        key: label.id,
        value: label.id,
        label: label.name,
        count: matching.length,
        totals: { estimate: estimateTotal(matching) },
      })
    }
    const unlabeled = rows.filter(
      (task) => !store.db.task_label.some((link) => link.task_id === task.id),
    )
    if (unlabeled.length > 0) {
      groups.push({
        key: EMPTY_GROUP_KEY,
        value: null,
        label: '未设置',
        count: unlabeled.length,
        totals: { estimate: estimateTotal(unlabeled) },
      })
    }
    return groups
  }

  const buckets = new Map<string, Row[]>()
  for (const row of rows) {
    const value = fieldValue(store, row, groupBy)
    const key = isEmpty(value) ? EMPTY_GROUP_KEY : String(value)
    const current = buckets.get(key) ?? []
    current.push(row)
    buckets.set(key, current)
  }
  return [...buckets.entries()].map(([key, bucket]) => ({
    key,
    value: key === EMPTY_GROUP_KEY ? null : key,
    label: key === EMPTY_GROUP_KEY ? 'Unset' : key,
    count: bucket.length,
    totals: { estimate: estimateTotal(bucket) },
  }))
}

function selectedRows(
  store: PrototypeStore,
  rows: Row[],
  groupBy: string | undefined,
  groupKey: string | undefined,
): Row[] {
  if (!groupBy || groupKey === undefined) return rows
  const segment = groupKey.split(GROUP_PATH_SEP)[0] ?? groupKey
  if (groupBy === 'labelIds') {
    if (segment === EMPTY_GROUP_KEY) {
      return rows.filter((task) => !store.db.task_label.some((link) => link.task_id === task.id))
    }
    return rows.filter((task) =>
      store.db.task_label.some((link) => link.task_id === task.id && link.label_id === segment),
    )
  }
  return rows.filter((task) => {
    const value = fieldValue(store, task, groupBy)
    return segment === EMPTY_GROUP_KEY ? isEmpty(value) : String(value) === segment
  })
}

export function queryTasks(
  store: PrototypeStore,
  actorId: string,
  input: QuerySpec,
): Record<string, unknown> {
  const includeArchived = input.includeArchived === true
  let rows = store.db.task.filter((task) => includeArchived || task.archived_at === null)
  rows = rows.filter((task) => matchesFilter(store, task, input.filter, actorId))
  if (typeof input.search === 'string' && input.search.trim() !== '') {
    const term = input.search.trim().toLowerCase()
    rows = rows.filter((task) => taskSearchText(store, task).includes(term))
  }

  const sorted = rows.slice().sort((left, right) => {
    for (const item of input.sort ?? []) {
      const delta = compareScalar(
        fieldValue(store, left, item.fieldId),
        fieldValue(store, right, item.fieldId),
      )
      if (delta !== 0) return item.direction === 'desc' ? -delta : delta
    }
    return String(left.id).localeCompare(String(right.id))
  })

  const groupBy = input.groupBy?.[0]
  const summary = taskSummary(sorted)
  const totals = { estimate: estimateTotal(sorted) }
  const offset = Math.max(0, Math.trunc(Number(input.offset ?? 0)))
  const limit = Math.max(1, Math.min(200, Math.trunc(Number(input.limit ?? 50))))

  if (groupBy && input.groupKey === undefined) {
    return {
      rows: [],
      rowCount: sorted.length,
      totals,
      summary,
      groups: buildGroups(store, sorted, groupBy),
      ...(groupBy === 'labelIds' ? { groupTotalMode: 'multi-value-occurrences' } : {}),
    }
  }

  const segmentRows = selectedRows(store, sorted, groupBy, input.groupKey)
  return {
    rows: segmentRows.slice(offset, offset + limit).map((row) => taskToApi(store, row)),
    rowCount: segmentRows.length,
    totals,
    summary,
  }
}

export function parseQuerySpec(body: unknown): QuerySpec {
  return (body !== null && typeof body === 'object' && !Array.isArray(body)
    ? body
    : {}) as QuerySpec
}
