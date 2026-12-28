import type {
  DataGridDataSource,
  DataGridRow,
  DataGridRowsRequest,
  DataGridRowsResult,
  DataGridValue,
} from '@pactor-pro/components';

import type { FilterAstNode, QuerySpec } from '../query/types.js';

export function combineFilterAst(
  a?: FilterAstNode,
  b?: FilterAstNode,
): FilterAstNode | undefined {
  const items = [a, b].filter((x): x is FilterAstNode => Boolean(x));
  if (items.length === 0) return undefined;
  if (items.length === 1) return items[0];
  return { kind: 'group', op: 'and', children: items };
}

export function filtersRecordToFilterAst(
  filters: Record<string, string | string[]>,
): FilterAstNode | undefined {
  const children: FilterAstNode[] = [];
  for (const [fieldId, value] of Object.entries(filters)) {
    if (typeof value === 'string') {
      if (value !== '') children.push({ kind: 'cond', fieldId, op: 'eq', value });
    } else if (Array.isArray(value) && value.length > 0) {
      children.push({ kind: 'cond', fieldId, op: 'in', value: value.slice() });
    }
  }
  if (children.length === 0) return undefined;
  if (children.length === 1) return children[0];
  return { kind: 'group', op: 'and', children };
}

export function dataGridRequestToQuerySpec(
  req: DataGridRowsRequest,
  extraFilter?: FilterAstNode,
): QuerySpec {
  return {
    filter: combineFilterAst(extraFilter, filtersRecordToFilterAst(req.filters)),
    sort: (req.sort ?? []).map((s) => ({ fieldId: s.key, direction: s.dir })),
    offset: Math.max(0, Math.trunc(req.start)),
    limit: Math.max(1, Math.trunc(req.end - req.start)),
    ...(req.search && req.search.trim() ? { search: req.search } : {}),
    ...(req.groupBy && req.groupBy.length > 0 ? { groupBy: [...req.groupBy] } : {}),
    ...(req.groupKey !== undefined ? { groupKey: req.groupKey } : {}),
    ...(req.expandedGroups !== undefined ? { expandedGroups: [...req.expandedGroups] } : {}),
  };
}

export function toDataGridScalar(value: unknown): DataGridValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  return null;
}

export interface ServerQueryResponseShape {
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  totals?: Record<string, number | null>;
  groups?: Array<{
    key: string;
    value: unknown;
    label?: string;
    count: number;
    totals?: Record<string, number | null>;
  }>;
}

export function queryResultToDataGridResult(
  serverRes: ServerQueryResponseShape,
  fieldMap?: Record<string, string>,
): DataGridRowsResult {
  const rows = serverRes.rows.map((row) => {
    const out: Record<string, DataGridValue> = {
      id: String(toDataGridScalar(row.id) ?? ''),
    };
    for (const [key, value] of Object.entries(row)) {
      if (key === 'id') continue;
      const targetKey = fieldMap?.[key] ?? key;
      if (targetKey === 'id') continue;
      out[targetKey] = toDataGridScalar(value);
    }
    return out as DataGridRow;
  });

  const groups = serverRes.groups?.map((g) => ({
    key: g.key,
    value: toDataGridScalar(g.value),
    ...(g.label !== undefined ? { label: g.label } : {}),
    count: g.count,
    ...(g.totals !== undefined ? { totals: g.totals } : {}),
  }));

  return {
    rows,
    rowCount: serverRes.rowCount,
    totals: serverRes.totals,
    ...(groups !== undefined ? { groups } : {}),
  };
}

export function createTaskDataSource(options?: {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  extraFilter?: FilterAstNode;
  fieldMap?: Record<string, string>;
}): DataGridDataSource {
  const endpoint = options?.endpoint ?? '/api/tasks/query';
  return {
    getRows: async (req) => {
      const fetchImpl = options?.fetchImpl ?? fetch;
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dataGridRequestToQuerySpec(req, options?.extraFilter)),
        signal: req.signal,
      });
      if (!response.ok) {
        throw new Error(`task query failed: ${response.status}`);
      }
      const body = (await response.json()) as ServerQueryResponseShape;
      return queryResultToDataGridResult(body, options?.fieldMap);
    },
  };
}
