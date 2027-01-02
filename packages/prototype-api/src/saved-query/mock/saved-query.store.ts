import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import { optionalString, requiredText } from '../../shared/domain.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'
import { parseJsonArray, parseJsonField } from '../../shared/prototype-state.js'
import { savedQueryToApi } from '../../shared/serializers.js'
import { queryTasks } from '../../shared/task-query.js'

function jsonOr(value: unknown, fallback: unknown): string {
  return JSON.stringify(value === undefined ? fallback : value)
}

export class SavedQueryStore {
  constructor(private readonly store: PrototypeStore) {}

  list(actorId: string, query: Record<string, unknown>): Record<string, unknown> {
    const view = optionalString(query.view)
    const projectId = optionalString(query.projectId)
    const savedQueries = this.store.db.saved_query
      .filter((row) => row.workspace_id === this.store.workspaceId())
      .filter((row) => {
        if (row.share === 'personal' && row.owner_id !== actorId) return false
        if (view === 'mine' && row.owner_id !== actorId) return false
        if (view === 'team' && row.share !== 'team') return false
        if (projectId) {
          const ids = parseJsonArray<string>(row.project_ids_json)
          if (ids.length > 0 && !ids.includes(projectId)) return false
        }
        return true
      })
      .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))
      .map((row) => savedQueryToApi(row, actorId))
    return { savedQueries }
  }

  get(actorId: string, savedQueryId: string): Record<string, unknown> {
    const row = findById(this.store.db.saved_query, savedQueryId)
    if (!row) notFound('保存视图不存在')
    if (row.share === 'personal' && row.owner_id !== actorId) notFound('保存视图不存在')
    return { savedQuery: savedQueryToApi(row, actorId) }
  }

  create(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const name = requiredText(body.name, 'name')
    const timestamp = this.store.now()
    const row: Record<string, any> = {
      id: `sq_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      name,
      icon: optionalString(body.icon) ?? null,
      owner_id: actorId,
      share: body.share === 'team' ? 'team' : 'personal',
      project_ids_json: jsonOr(body.projectIds, []),
      filter_json: jsonOr(body.filter, null),
      sort_json: jsonOr(body.sort, []),
      group_by_json: jsonOr(body.groupBy, []),
      default_view: optionalString(body.defaultView) ?? 'list',
      layout_json: jsonOr(body.layout, {}),
      version: 1,
      created_at: timestamp,
      updated_at: timestamp,
    }
    this.store.db.saved_query.push(row)
    return { savedQuery: savedQueryToApi(row, actorId) }
  }

  update(actorId: string, savedQueryId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.saved_query, savedQueryId)
    if (!row) notFound('保存视图不存在')
    if (row.owner_id !== actorId) invalid('savedQueryId', '只有视图所有者可以修改')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if ('name' in body) row.name = requiredText(body.name, 'name')
    if ('icon' in body) row.icon = optionalString(body.icon) ?? null
    if ('share' in body) {
      if (body.share !== 'team' && body.share !== 'personal') invalid('share', '共享范围不合法')
      row.share = body.share
    }
    if ('projectIds' in body) row.project_ids_json = jsonOr(body.projectIds, [])
    if ('filter' in body) row.filter_json = jsonOr(body.filter, null)
    if ('sort' in body) row.sort_json = jsonOr(body.sort, [])
    if ('groupBy' in body) row.group_by_json = jsonOr(body.groupBy, [])
    if ('defaultView' in body || 'viewType' in body) {
      row.default_view = optionalString(body.defaultView ?? body.viewType) ?? 'list'
    }
    if ('layout' in body) row.layout_json = jsonOr(body.layout, {})
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    return { savedQuery: savedQueryToApi(row, actorId) }
  }

  delete(actorId: string, savedQueryId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.saved_query, savedQueryId)
    if (!row) notFound('保存视图不存在')
    if (row.owner_id !== actorId) invalid('savedQueryId', '只有视图所有者可以删除')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    this.store.db.saved_query = this.store.db.saved_query.filter((entry) => entry.id !== savedQueryId)
    this.store.db.navigation_entry = this.store.db.navigation_entry.filter(
      (entry) => !(entry.kind === 'savedQuery' && entry.ref_id === savedQueryId),
    )
    return { ok: true, id: savedQueryId }
  }

  execute(actorId: string, savedQueryId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.saved_query, savedQueryId)
    if (!row) notFound('保存视图不存在')
    if (row.share === 'personal' && row.owner_id !== actorId) notFound('保存视图不存在')
    const projectIds = parseJsonArray<string>(row.project_ids_json)
    const bodyProjectId = optionalString(body.projectId)
    const filter = parseJsonField<Record<string, unknown> | null>(row.filter_json, null)
    const effectiveFilter =
      projectIds.length > 0 || bodyProjectId
        ? {
            kind: 'group',
            op: 'and',
            children: [
              ...(filter ? [filter] : []),
              {
                kind: 'cond',
                fieldId: 'projectId',
                op: 'in',
                value: bodyProjectId ?? projectIds,
              },
            ],
          }
        : filter
    return queryTasks(this.store, actorId, {
      ...(effectiveFilter ? { filter: effectiveFilter as never } : {}),
      sort: parseJsonArray(row.sort_json),
      groupBy: parseJsonArray<string>(row.group_by_json),
      ...(typeof body.groupKey === 'string' ? { groupKey: body.groupKey } : {}),
      ...(typeof body.limit === 'number' ? { limit: body.limit } : {}),
      ...(typeof body.offset === 'number' ? { offset: body.offset } : {}),
      ...(typeof body.search === 'string' ? { search: body.search } : {}),
    })
  }
}
