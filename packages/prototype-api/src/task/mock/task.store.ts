import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import type { Row } from '../../shared/prototype-state.js'
import {
  appendActivity,
  asRecord,
  booleanValue,
  requireTask,
  rowId,
  taskCustomData,
} from '../../shared/domain.js'
import { assertExpectedVersion, guardRejected, invalid } from '../../shared/errors.js'
import { taskToApi } from '../../shared/serializers.js'
import { parseQuerySpec, queryTasks } from '../../shared/task-query.js'
import { refreshAutoMilestonesAfterTaskChange } from '../../milestone/mock/milestone.store.js'

const PRIORITIES = new Set(['none', 'low', 'normal', 'high', 'urgent'])
const RESERVED_DATA_KEYS = new Set([
  'id', 'title', 'code', 'description', 'statusId', 'statusCategory', 'status_id', 'status_category',
  'priority', 'estimate', 'assigneeId', 'assignee_id', 'executorId', 'ownerId', 'dueDate', 'due_day',
  'startDate', 'start_day', 'endDate', 'version', 'workspaceId', 'projectId', 'typeId', 'createdBy',
  'created_at', 'createdAt', 'completedAt', 'archivedAt', 'data_json', 'updated_at',
])

function nullableDay(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string') invalid(field, `${field} 日期格式不合法`)
  const day = value.slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(`${day}T00:00:00.000Z`))) {
    invalid(field, `${field} 日期格式不合法`)
  }
  return day
}

function cleanCustomData(value: unknown): Record<string, unknown> {
  const data = asRecord(value)
  const clean: Record<string, unknown> = {}
  for (const [key, entry] of Object.entries(data)) {
    if (!RESERVED_DATA_KEYS.has(key) && entry !== undefined) clean[key] = entry
  }
  return clean
}

function validateCustomData(
  store: PrototypeStore,
  typeId: string,
  data: Record<string, unknown>,
): void {
  const boundIds = new Set(
    store.db.type_field.filter((entry) => entry.type_id === typeId).map((entry) => String(entry.field_id)),
  )
  for (const [key, value] of Object.entries(data)) {
    const definition = store.db.field_def.find((entry) => entry.id === key || entry.key === key)
    if (!definition) continue
    if (boundIds.size > 0 && !boundIds.has(String(definition.id))) continue
    if (value === null || value === undefined) continue
    const valueType = String(definition.value_type)
    if (valueType === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      invalid(key, `${String(definition.label)} 必须是数字`)
    }
    if (valueType === 'boolean' && typeof value !== 'boolean') {
      invalid(key, `${String(definition.label)} 必须是布尔值`)
    }
    if (valueType === 'enum') {
      const options = store.db.field_option
        .filter((entry) => entry.field_id === definition.id && booleanValue(entry.active, true))
        .map((entry) => String(entry.value))
      if (options.length > 0 && !options.includes(String(value))) {
        invalid(key, `${String(definition.label)} 的选项不合法`)
      }
    }
    if (valueType === 'date' && (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(value))) {
      invalid(key, `${String(definition.label)} 必须是日期`)
    }
    if (valueType === 'url' && typeof value !== 'string') {
      invalid(key, `${String(definition.label)} 必须是链接`)
    }
  }
}

function resolveStatus(store: PrototypeStore, target: string): { id: string; category: string } | undefined {
  const statuses = store.config.statusScheme.statuses.filter((entry) => entry.enabled !== false)
  const byId = statuses.find((entry) => entry.id === target)
  if (byId) return { id: byId.id, category: byId.category }
  const byCategory = statuses.find((entry) => entry.category === target)
  return byCategory ? { id: byCategory.id, category: byCategory.category } : undefined
}

function replaceTaskLinks(store: PrototypeStore, taskId: string, labelIds: unknown): void {
  if (!Array.isArray(labelIds)) return
  const valid = [...new Set(labelIds.map(String))].filter((id) => Boolean(findById(store.db.label, id)))
  store.db.task_label = store.db.task_label.filter((link) => link.task_id !== taskId)
  const timestamp = store.now()
  for (const labelId of valid) {
    store.db.task_label.push({ task_id: taskId, label_id: labelId, created_at: timestamp })
  }
}

export class TaskStore {
  constructor(private readonly store: PrototypeStore) {}

  list(actorId: string, query: Record<string, unknown>): Record<string, unknown> {
    const filterParts: Array<Record<string, unknown>> = []
    if (typeof query.projectId === 'string' && query.projectId) {
      filterParts.push({ kind: 'cond', fieldId: 'projectId', op: 'eq', value: query.projectId })
    }
    if (typeof query.statusCategory === 'string' && query.statusCategory) {
      filterParts.push({ kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: query.statusCategory })
    }
    if (typeof query.assigneeId === 'string' && query.assigneeId) {
      filterParts.push({ kind: 'cond', fieldId: 'assigneeId', op: 'eq', value: query.assigneeId })
    }
    return queryTasks(this.store, actorId, {
      ...(filterParts.length > 0
        ? { filter: { kind: 'group', op: 'and', children: filterParts } }
        : {}),
      ...(query.limit !== undefined ? { limit: Number(query.limit) } : {}),
      ...(query.offset !== undefined ? { offset: Number(query.offset) } : {}),
      ...(typeof query.search === 'string' && query.search ? { search: query.search } : {}),
      ...(query.includeArchived === true || query.includeArchived === 'true'
        ? { includeArchived: true }
        : {}),
    })
  }

  query(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    return queryTasks(this.store, actorId, parseQuerySpec(body))
  }

  create(actorId: string, body: Record<string, unknown>, allowReplay = true): Record<string, unknown> {
    const title = typeof body.title === 'string' ? body.title.trim() : ''
    if (!title) invalid('title', '任务标题不能为空')
    const projectId = typeof body.projectId === 'string' && body.projectId ? body.projectId : 'proj-default'
    const project = findById(this.store.db.project, projectId)
    if (!project || project.status !== 'active') invalid('projectId', '所属项目不存在')
    const typeId = typeof body.typeId === 'string' && body.typeId.trim() ? body.typeId.trim() : 'Task'
    const priority = typeof body.priority === 'string' ? body.priority : 'normal'
    if (!PRIORITIES.has(priority)) invalid('priority', '任务优先级不合法')
    const startDay = nullableDay(body.startDate ?? body.startDay, 'startDate')
    const dueDay = nullableDay(body.dueDate ?? body.dueDay, 'dueDate')
    if (startDay && dueDay && startDay > dueDay) invalid('dueDate', '截止日期不能早于开始日期')
    const estimate = body.estimate === null || body.estimate === undefined || body.estimate === ''
      ? null
      : Number(body.estimate)
    if (estimate !== null && (!Number.isFinite(estimate) || estimate < 0)) invalid('estimate', '工作量不合法')
    const data = cleanCustomData(body.data ?? body.customData)
    validateCustomData(this.store, typeId, data)
    const executorId = body.executorId ?? body.assigneeId
    if (executorId !== null && executorId !== undefined && typeof executorId !== 'string') {
      invalid('assigneeId', '负责人不合法')
    }
    const requestedStatus = typeof body.statusId === 'string'
      ? body.statusId
      : typeof body.statusCategory === 'string'
        ? body.statusCategory
        : this.store.config.statusScheme.defaultStatus
    const status = resolveStatus(this.store, requestedStatus)
    if (!status) invalid('statusId', '任务状态不合法')
    const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''

    const create = (): Record<string, unknown> => {
      const timestamp = this.store.now()
      const row: Row = {
        id: rowId('task', this.store),
        title,
        status_id: status.id,
        status_category: status.category,
        priority,
        estimate,
        assignee_id: typeof executorId === 'string' && executorId ? executorId : null,
        due_day: dueDay,
        version: 1,
        data_json: JSON.stringify(data),
        updated_at: timestamp,
        workspace_id: this.store.workspaceId(),
        project_id: projectId,
        type_id: typeId,
        code: `T-${this.store.db.task.length + 1}`,
        description: body.description === undefined ? '' : String(body.description),
        created_by: actorId,
        owner_id: typeof body.ownerId === 'string' && body.ownerId ? body.ownerId : actorId,
        start_day: startDay,
        completed_at: status.category === 'done' ? timestamp : null,
        created_at: timestamp,
        archived_at: null,
        parent_id: typeof body.parentId === 'string' && body.parentId ? body.parentId : null,
      }
      if (row.parent_id && !findById(this.store.db.task, row.parent_id)) {
        invalid('parentId', '父任务不存在')
      }
      this.store.db.task.push(row)
      replaceTaskLinks(this.store, String(row.id), body.labelIds)
      appendActivity(this.store, String(row.id), 'task.created', actorId, {
        after: {
          title,
          typeId,
          statusId: status.id,
          priority,
          ownerId: row.owner_id,
          executorId: row.assignee_id,
          dueDate: dueDay,
        },
      })
      return { task: taskToApi(this.store, row), id: row.id }
    }

    if (allowReplay && idempotencyKey) {
      return this.store.idempotent('task.create', idempotencyKey, { title, projectId, typeId, data }, create)
    }
    return create()
  }

  get(taskId: string): Record<string, unknown> {
    const task = requireTask(this.store, taskId)
    return { task: taskToApi(this.store, task) }
  }

  update(taskId: string, actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = requireTask(this.store, taskId)
    let statusChanged = false
    if ('expectedVersion' in body) {
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        invalid('expectedVersion', '必须提供有效的版本号')
      }
      assertExpectedVersion(row, body)
    }
    const patch = body.patch !== undefined ? asRecord(body.patch) : body
    const before = taskToApi(this.store, row)
    if ('title' in patch) {
      if (typeof patch.title !== 'string' || !patch.title.trim()) invalid('title', '任务标题不能为空')
      row.title = patch.title.trim()
    }
    if ('description' in patch) row.description = patch.description === null ? '' : String(patch.description)
    if ('priority' in patch) {
      if (typeof patch.priority !== 'string' || !PRIORITIES.has(patch.priority)) invalid('priority', '任务优先级不合法')
      row.priority = patch.priority
    }
    if ('estimate' in patch) {
      if (patch.estimate === null || patch.estimate === '') row.estimate = null
      else {
        const estimate = Number(patch.estimate)
        if (!Number.isFinite(estimate) || estimate < 0) invalid('estimate', '工作量不合法')
        row.estimate = estimate
      }
    }
    if ('ownerId' in patch) row.owner_id = typeof patch.ownerId === 'string' && patch.ownerId ? patch.ownerId : null
    if ('assigneeId' in patch || 'executorId' in patch) {
      const executorId = patch.executorId !== undefined ? patch.executorId : patch.assigneeId
      row.assignee_id = typeof executorId === 'string' && executorId ? executorId : null
    }
    if ('startDate' in patch || 'startDay' in patch || 'start' in patch) {
      row.start_day = nullableDay(patch.startDate ?? patch.startDay ?? patch.start, 'startDate')
    }
    if ('dueDate' in patch || 'dueDay' in patch || 'end' in patch) {
      row.due_day = nullableDay(patch.dueDate ?? patch.dueDay ?? patch.end, 'dueDate')
    }
    if (row.start_day && row.due_day && row.start_day > row.due_day) {
      invalid('dueDate', '截止日期不能早于开始日期')
    }
    if ('data' in patch) {
      const clean = cleanCustomData(patch.data)
      validateCustomData(this.store, String(row.type_id), clean)
      row.data_json = JSON.stringify({ ...taskCustomData(row), ...clean })
    }
    if ('labelIds' in patch) replaceTaskLinks(this.store, taskId, patch.labelIds)
    if ('projectId' in patch && typeof patch.projectId === 'string' && patch.projectId) {
      if (!findById(this.store.db.project, patch.projectId)) invalid('projectId', '所属项目不存在')
      row.project_id = patch.projectId
    }
    if ('typeId' in patch && typeof patch.typeId === 'string' && patch.typeId) row.type_id = patch.typeId
    if ('statusId' in patch || 'statusCategory' in patch) {
      const target = String(patch.statusId ?? patch.statusCategory)
      const resolved = resolveStatus(this.store, target)
      if (!resolved) invalid('statusId', '任务状态不合法')
      this.applyStatus(row, resolved.id, actorId)
      statusChanged = true
    }
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    if (statusChanged) refreshAutoMilestonesAfterTaskChange(this.store, taskId, actorId)
    const after = taskToApi(this.store, row)
    appendActivity(this.store, taskId, 'task.updated', actorId, {
      before: changedValues(before, after),
      after: changedValues(after, before),
    })
    return { task: after }
  }

  delete(taskId: string, actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = requireTask(this.store, taskId)
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const timestamp = this.store.now()
    row.archived_at = timestamp
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = timestamp
    appendActivity(this.store, taskId, 'task.archived', actorId, {
      before: { archivedAt: null },
      after: { archivedAt: timestamp },
    })
    return { ok: true, taskId, version: row.version }
  }

  setParent(taskId: string, actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = requireTask(this.store, taskId)
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const parentId = body.parentId === null || body.parentId === undefined || body.parentId === ''
      ? null
      : String(body.parentId)
    if (parentId === taskId) invalid('parentId', '任务不能作为自己的父任务')
    if (parentId) {
      let cursor: Row | undefined = requireTask(this.store, parentId)
      const visited = new Set<string>([taskId])
      while (cursor) {
        const cursorId = String(cursor.id)
        if (visited.has(cursorId)) invalid('parentId', '父子关系不能形成循环')
        visited.add(cursorId)
        cursor = cursor.parent_id ? findById(this.store.db.task, cursor.parent_id) : undefined
      }
    }
    row.parent_id = parentId
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    appendActivity(this.store, taskId, 'task.parent_changed', actorId, { parentId })
    return { task: taskToApi(this.store, row) }
  }

  children(taskId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const rows = this.store.db.task
      .filter((row) => row.parent_id === taskId && row.archived_at === null)
      .map((row) => taskToApi(this.store, row))
    const effective = rows.filter((row) => row.statusCategory !== 'canceled')
    const doneCount = effective.filter((row) => row.statusCategory === 'done').length
    return {
      items: rows,
      rows,
      summary: {
        totalCount: effective.length,
        doneCount,
        completionRate: effective.length === 0 ? null : doneCount / effective.length,
      },
    }
  }

  command(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const type = typeof body.type === 'string' ? body.type : ''
    const taskId = typeof body.itemId === 'string'
      ? body.itemId
      : typeof body.taskId === 'string'
        ? body.taskId
        : ''
    if (type === 'task.create') {
      const rest = { ...body }
      delete rest.type
      return { ok: true, ...this.create(actorId, rest) }
    }
    if (!taskId) invalid('taskId', '缺少任务 ID')
    if (type === 'task.update') {
      const rest = { ...body }
      delete rest.type
      delete rest.itemId
      delete rest.taskId
      return { ok: true, ...this.update(taskId, actorId, rest) }
    }
    if (type === 'task.archive') return this.delete(taskId, actorId, body)
    if (type === 'task.reschedule') {
      return {
        ok: true,
        ...this.update(taskId, actorId, {
          expectedVersion: body.expectedVersion,
          patch: {
            startDate: body.start ?? body.startDate,
            dueDate: body.end ?? body.dueDate,
          },
        }),
      }
    }
    if (type === 'task.move') {
      const row = requireTask(this.store, taskId)
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        invalid('expectedVersion', '必须提供版本号')
      }
      assertExpectedVersion(row, body)
      const target = typeof body.targetColumnKey === 'string' ? body.targetColumnKey : ''
      const resolved = resolveStatus(this.store, target)
      if (!resolved) invalid('targetColumnKey', '目标任务状态不合法')
      this.applyStatus(row, resolved.id, actorId)
      row.version = Number(row.version ?? 1) + 1
      const timestamp = this.store.now()
      row.updated_at = timestamp
      refreshAutoMilestonesAfterTaskChange(this.store, taskId, actorId)
      const task = taskToApi(this.store, row)
      return {
        ok: true,
        taskId,
        statusId: row.status_id,
        statusCategory: row.status_category,
        version: row.version,
        task,
      }
    }
    invalid('type', '不支持的任务命令')
  }

  private applyStatus(row: Row, toStatusId: string, actorId: string): void {
    const scheme = this.store.config.statusScheme
    const target = scheme.statuses.find((status) => status.id === toStatusId)
    if (!target || target.enabled === false) invalid('targetColumnKey', '目标任务状态不合法')
    const current = String(row.status_id)
    if (current !== toStatusId) {
      const transition = scheme.transitions.find(
        (entry) => entry.enabled && entry.from === current && entry.to === toStatusId,
      )
      if (!transition) guardRejected(`不允许从 ${current} 流转到 ${toStatusId}`)
      for (const fieldId of transition.requiredFields) {
        const definition = findById(this.store.db.field_def, fieldId)
        const value = taskCustomData(row)[fieldId]
        if (value === undefined || value === null || value === '') {
          guardRejected(`状态流转缺少必填字段：${String(definition?.label ?? fieldId)}`)
        }
      }
      const from = current
      row.status_id = target.id
      row.status_category = target.category
      row.completed_at = target.category === 'done' ? this.store.now() : null
      appendActivity(this.store, String(row.id), 'task.status_changed', actorId, {
        fromStatusId: from,
        toStatusId: target.id,
      })
    }
  }
}

function changedValues(next: Record<string, unknown>, previous: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {}
  for (const key of new Set([...Object.keys(next), ...Object.keys(previous)])) {
    if (JSON.stringify(next[key]) !== JSON.stringify(previous[key])) {
      result[key] = next[key] ?? null
    }
  }
  return result
}
