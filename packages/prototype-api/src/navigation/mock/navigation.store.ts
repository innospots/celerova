import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import { optionalString, requiredText } from '../../shared/domain.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'
import { queryTasks } from '../../shared/task-query.js'

const DIMENSION_LABELS: Record<string, string> = {
  priority: '优先级',
  statusCategory: '状态类别',
  statusId: '状态',
  typeId: '任务类型',
  assignee: '负责人',
  ownerId: '任务负责人',
  dueDate: '截止日期',
  startDate: '开始日期',
  labelIds: '任务标签',
}

function navigationToApi(row: Record<string, any>): Record<string, unknown> {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    ownerId: row.owner_id,
    kind: row.kind,
    refId: row.ref_id || null,
    fieldId: row.field_id || null,
    title: row.title,
    sortOrder: Number(row.sort_order ?? 0),
    defaultView: row.default_view ?? 'list',
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.kind === 'dimension' && row.ref_id ? { value: row.ref_id } : {}),
  }
}

export class NavigationStore {
  constructor(private readonly store: PrototypeStore) {}

  private resolveEntry(
    row: Record<string, any>,
    actorId: string,
  ): Record<string, unknown> {
    const base = navigationToApi(row)
    if (row.kind === 'savedQuery') {
      const savedQuery = findById(this.store.db.saved_query, row.ref_id)
      if (
        !savedQuery ||
        (savedQuery.share === 'personal' && savedQuery.owner_id !== actorId)
      ) {
        return { ...base, broken: true, resolvedLabel: '已失效的过滤标签' }
      }
      return { ...base, broken: false, resolvedLabel: savedQuery.name }
    }
    if (row.kind === 'milestone') {
      const milestone = findById(this.store.db.milestone, row.ref_id)
      if (!milestone || milestone.archived_at !== null) {
        return { ...base, broken: true, resolvedLabel: '已失效的里程碑' }
      }
      return { ...base, broken: false, resolvedLabel: milestone.title }
    }
    const field = findById(this.store.db.field_def, row.field_id)
    const builtIn = Object.hasOwn(DIMENSION_LABELS, String(row.field_id))
    if ((!builtIn && !field) || field?.lifecycle === 'archived') {
      return { ...base, broken: true, resolvedLabel: '已失效的字段维度' }
    }
    const label =
      row.title ||
      DIMENSION_LABELS[String(row.field_id)] ||
      field?.label ||
      String(row.field_id)
    return { ...base, broken: false, resolvedLabel: label }
  }

  list(actorId: string, query: Record<string, unknown>): Record<string, unknown> {
    const kind = optionalString(query.kind)
    const includeAll = query.all === true || query.all === 'true'
    const entries = this.store.db.navigation_entry
      .filter((row) => row.workspace_id === this.store.workspaceId())
      .filter((row) => includeAll || row.owner_id === actorId)
      .filter((row) => !kind || row.kind === kind)
      .sort(
        (left, right) =>
          Number(left.sort_order ?? 0) - Number(right.sort_order ?? 0) ||
          String(left.id).localeCompare(String(right.id)),
      )
      .map((row) => this.resolveEntry(row, actorId))
    return { entries, total: entries.length }
  }

  create(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const kind = requiredText(body.kind ?? 'savedQuery', 'kind')
    if (!['savedQuery', 'dimension', 'milestone'].includes(kind)) {
      invalid('kind', `不支持的固定导航类型：${kind}`)
    }
    const customTitle = optionalString(body.title)
    let refId = optionalString(body.refId) ?? ''
    const fieldId = optionalString(body.fieldId) ?? ''
    let defaultTitle = ''

    if (kind === 'savedQuery') {
      const savedQuery = findById(this.store.db.saved_query, requiredText(refId, 'refId'))
      if (
        !savedQuery ||
        (savedQuery.share === 'personal' && savedQuery.owner_id !== actorId)
      ) {
        notFound('保存视图不存在')
      }
      refId = String(savedQuery.id)
      defaultTitle = String(savedQuery.name)
    } else if (kind === 'milestone') {
      const milestone = findById(this.store.db.milestone, requiredText(refId, 'refId'))
      if (!milestone || milestone.archived_at !== null) notFound('里程碑不存在')
      refId = String(milestone.id)
      defaultTitle = String(milestone.title)
    } else {
      if (!fieldId) invalid('fieldId', 'fieldId 不能为空')
      const field = findById(this.store.db.field_def, fieldId)
      const builtIn = Object.hasOwn(DIMENSION_LABELS, fieldId)
      if (!builtIn && !field) notFound('字段不存在')
      if (field?.lifecycle === 'archived') invalid('fieldId', '字段已归档，不能固定到导航')
      const label = DIMENSION_LABELS[fieldId] ?? String(field?.label ?? fieldId)
      const value = optionalString(body.value)
      if (value) {
        refId = value
        defaultTitle = `${label} / ${value}`
      } else {
        defaultTitle = label
      }
    }

    const title = customTitle ?? defaultTitle
    const timestamp = this.store.now()
    const defaultView = optionalString(body.defaultView) ?? 'list'
    const existing = this.store.db.navigation_entry.find(
      (row) =>
        row.workspace_id === this.store.workspaceId() &&
        row.owner_id === actorId &&
        row.kind === kind &&
        String(row.ref_id ?? '') === refId &&
        String(row.field_id ?? '') === fieldId,
    )
    if (existing) {
      existing.title = title
      existing.default_view = defaultView
      existing.version = Number(existing.version ?? 1) + 1
      existing.updated_at = timestamp
      return { entry: this.resolveEntry(existing, actorId), created: false }
    }

    const maxOrder = this.store.db.navigation_entry
      .filter(
        (row) =>
          row.workspace_id === this.store.workspaceId() &&
          row.owner_id === actorId,
      )
      .reduce(
      (max, row) => Math.max(max, Number(row.sort_order ?? 0)),
      0,
    )
    const row: Record<string, any> = {
      id: `nav_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      owner_id: actorId,
      kind,
      ref_id: refId ?? '',
      field_id: fieldId ?? '',
      title,
      sort_order: Number.isFinite(Number(body.sortOrder)) ? Number(body.sortOrder) : maxOrder + 10,
      default_view: defaultView,
      version: 1,
      created_at: timestamp,
      updated_at: timestamp,
    }
    this.store.db.navigation_entry.push(row)
    return { entry: this.resolveEntry(row, actorId), created: true }
  }

  update(navigationId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.navigation_entry, navigationId)
    if (!row) notFound('固定导航不存在')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if ('title' in body) row.title = requiredText(body.title, 'title')
    if ('kind' in body) row.kind = requiredText(body.kind, 'kind')
    if ('refId' in body) row.ref_id = optionalString(body.refId) ?? ''
    if ('fieldId' in body) row.field_id = optionalString(body.fieldId) ?? ''
    if ('sortOrder' in body) {
      if (!Number.isFinite(Number(body.sortOrder))) invalid('sortOrder', '排序值不合法')
      row.sort_order = Number(body.sortOrder)
    }
    if ('defaultView' in body) row.default_view = optionalString(body.defaultView) ?? 'list'
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    return { entry: this.resolveEntry(row, String(row.owner_id)) }
  }

  delete(navigationId: string): Record<string, unknown> {
    const row = findById(this.store.db.navigation_entry, navigationId)
    if (!row) notFound('固定导航不存在')
    this.store.db.navigation_entry = this.store.db.navigation_entry.filter(
      (entry) => entry.id !== navigationId,
    )
    return { ok: true, id: navigationId }
  }

  dimensionValues(actorId: string, query: Record<string, unknown>): Record<string, unknown> {
    const fieldId = requiredText(query.fieldId ?? query.groupBy, 'fieldId')
    if (!findById(this.store.db.field_def, fieldId)) notFound('字段不存在')
    const result = queryTasks(this.store, actorId, {
      groupBy: [fieldId],
      ...(typeof query.projectId === 'string' && query.projectId
        ? {
            filter: {
              kind: 'cond',
              fieldId: 'projectId',
              op: 'eq',
              value: query.projectId,
            },
          }
        : {}),
    })
    const groups = Array.isArray(result.groups) ? result.groups : []
    return {
      fieldId,
      groups,
      rowCount: Number(result.rowCount ?? 0),
      values: groups.map((group) => ({
        value: (group as Record<string, unknown>).value,
        label: (group as Record<string, unknown>).label,
        count: (group as Record<string, unknown>).count,
      })),
    }
  }
}
