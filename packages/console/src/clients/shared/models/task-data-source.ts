import type {
  DataGridDataSource,
  DataGridRow,
  DataGridRowsRequest,
  DataGridRowsResult,
  DataGridValue,
  SwimlaneItemChange,
} from '@pactor-pro/components'
import { apiPath } from '../api/contract-path'
import type { FilterAstNode, QuerySpec } from './task-view-types'

export type ConsoleFetcher = (
  input: string | URL | Request,
  init?: RequestInit,
) => Promise<Response>

function combineFilterAst(
  left?: FilterAstNode,
  right?: FilterAstNode,
): FilterAstNode | undefined {
  const items = [left, right].filter((item): item is FilterAstNode => Boolean(item))
  if (items.length === 0) return undefined
  if (items.length === 1) return items[0]
  return { kind: 'group', op: 'and', children: items }
}

function filtersRecordToFilterAst(
  filters: Record<string, string | string[]>,
): FilterAstNode | undefined {
  const children: FilterAstNode[] = []
  for (const [fieldId, value] of Object.entries(filters)) {
    if (typeof value === 'string') {
      if (value !== '') children.push({ kind: 'cond', fieldId, op: 'eq', value })
    } else if (Array.isArray(value) && value.length > 0) {
      children.push({ kind: 'cond', fieldId, op: 'in', value: value.slice() })
    }
  }
  if (children.length === 0) return undefined
  if (children.length === 1) return children[0]
  return { kind: 'group', op: 'and', children }
}

export function dataGridRequestToQuerySpec(
  request: DataGridRowsRequest,
  extraFilter?: FilterAstNode,
): QuerySpec {
  const filter = combineFilterAst(extraFilter, filtersRecordToFilterAst(request.filters))
  return {
    ...(filter !== undefined ? { filter } : {}),
    sort: (request.sort ?? []).map((item) => ({
      fieldId: item.key,
      direction: item.dir,
    })),
    offset: Math.max(0, Math.trunc(request.start)),
    limit: Math.max(1, Math.trunc(request.end - request.start)),
    ...(request.search && request.search.trim() ? { search: request.search } : {}),
    ...(request.groupBy && request.groupBy.length > 0
      ? { groupBy: [...request.groupBy] }
      : {}),
    ...(request.groupKey !== undefined ? { groupKey: request.groupKey } : {}),
    ...(request.expandedGroups !== undefined
      ? { expandedGroups: [...request.expandedGroups] }
      : {}),
  }
}

function toDataGridScalar(value: unknown): DataGridValue {
  if (value === null || value === undefined) return null
  if (typeof value === 'string') return value
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean') return String(value)
  if (value instanceof Date) return value.toISOString()
  return null
}

interface ServerQueryResponseShape {
  rows: Array<Record<string, unknown>>
  rowCount: number
  totals?: Record<string, number | null>
  groups?: Array<{
    key: string
    value: unknown
    label?: string
    count: number
    totals?: Record<string, number | null>
  }>
}

function queryResultToDataGridResult(
  response: ServerQueryResponseShape,
  fieldMap?: Record<string, string>,
): DataGridRowsResult {
  const rows = response.rows.map((row) => {
    const output: Record<string, DataGridValue> = {
      id: String(toDataGridScalar(row.id) ?? ''),
    }
    for (const [key, value] of Object.entries(row)) {
      if (key === 'id') continue
      const targetKey = fieldMap?.[key] ?? key
      if (targetKey === 'id') continue
      output[targetKey] = toDataGridScalar(value)
    }
    return output as DataGridRow
  })

  const groups = response.groups?.map((group) => ({
    key: group.key,
    value: toDataGridScalar(group.value),
    ...(group.label !== undefined ? { label: group.label } : {}),
    count: group.count,
    ...(group.totals !== undefined ? { totals: group.totals } : {}),
  }))

  return {
    rows,
    rowCount: response.rowCount,
    ...(response.totals !== undefined ? { totals: response.totals } : {}),
    ...(groups !== undefined ? { groups } : {}),
  }
}

export function createTaskDataSource(options: {
  fetchImpl: ConsoleFetcher
  extraFilter?: FilterAstNode
  fieldMap?: Record<string, string>
}): DataGridDataSource {
  return {
    getRows: async (request) => {
      const response = await options.fetchImpl(apiPath('celerova.task.query'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          dataGridRequestToQuerySpec(request, options.extraFilter),
        ),
        signal: request.signal,
      })
      if (!response.ok) throw new Error(`task query failed: ${response.status}`)
      const body = (await response.json()) as ServerQueryResponseShape
      return queryResultToDataGridResult(body, options.fieldMap)
    },
  }
}

export function createKanbanOnItemChange(options: {
  fetchImpl: ConsoleFetcher
  getExpectedVersion: (itemId: string) => number
  onNonMoveChange?: (event: SwimlaneItemChange) => void | Promise<void>
}): (event: SwimlaneItemChange) => Promise<void> {
  return async (event) => {
    if (event.kind !== 'move') {
      if (options.onNonMoveChange) await options.onNonMoveChange(event)
      return
    }
    const command = {
      type: 'task.move',
      itemId: event.itemId,
      targetColumnKey: event.columnKey,
      ...(event.rowGroupKey !== undefined
        ? { targetRowGroupKey: event.rowGroupKey }
        : {}),
      expectedVersion: options.getExpectedVersion(event.itemId),
      additive: Boolean(event.additive),
    }
    const response = await options.fetchImpl(apiPath('celerova.task.command'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    })
    if (!response.ok) {
      throw new Error(`task.move failed with status ${response.status}`)
    }
  }
}
