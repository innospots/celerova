import { describe, expect, it, vi } from 'vitest';
import type { DataGridRowsRequest } from '@pactor-pro/components';

import {
  combineFilterAst,
  createTaskDataSource,
  dataGridRequestToQuerySpec,
  filtersRecordToFilterAst,
  queryResultToDataGridResult,
  toDataGridScalar,
} from '../src/index.js';
import type { FilterAstNode } from '../src/index.js';

function makeReq(over: Partial<DataGridRowsRequest> = {}): DataGridRowsRequest {
  return {
    start: 20,
    end: 40,
    sort: [{ key: 'title', dir: 'desc' }],
    filters: { priority: ['high', 'urgent'], status: 'todo', emptyCol: '' },
    search: 'alpha',
    signal: new AbortController().signal,
    ...over,
  };
}

describe('DataGrid ↔ QuerySpec 适配器', () => {
  it('分页、dir 排序映射与 filters 合并为 AST 且不破坏外部嵌套 OR 结构', () => {
    const extra = { kind: 'group' as const, op: 'or' as const, children: [{ kind: 'cond' as const, fieldId: 'priority', op: 'eq', value: 'low' }, { kind: 'cond' as const, fieldId: 'assignee', op: 'eq', value: 'currentUser' }] };
    const spec = dataGridRequestToQuerySpec(makeReq(), extra);
    expect(spec.offset).toBe(20);
    expect(spec.limit).toBe(20);
    expect(spec.sort).toEqual([{ fieldId: 'title', direction: 'desc' }]);
    expect(spec.search).toBe('alpha');
    expect(spec.filter).toEqual({
      kind: 'group',
      op: 'and',
      children: [
        extra,
        {
          kind: 'group',
          op: 'and',
          children: [
            { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] },
            { kind: 'cond', fieldId: 'status', op: 'eq', value: 'todo' },
          ],
        },
      ],
    });
  });

  it('filters 映射值正确', () => {
    const ast = dataGridRequestToQuerySpec(makeReq()).filter as { kind: string; children: Array<{ fieldId: string; op: string; value?: unknown }> };
    const children = ast.kind === 'group' ? ast.children : [];
    expect(children).toEqual([
      { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] },
      { kind: 'cond', fieldId: 'status', op: 'eq', value: 'todo' },
    ]);
  });

  it('combineFilterAst / filtersRecordToFilterAst 边界与标量转换', () => {
    const cond: FilterAstNode = { kind: 'cond', fieldId: 'status', op: 'eq', value: 'todo' };
    const filtersAst = filtersRecordToFilterAst({ status: 'todo', empty: '', none: [] });
    expect(filtersAst).toEqual(cond);
    expect(combineFilterAst(undefined, filtersAst)).toBe(filtersAst);
    expect(combineFilterAst(cond, undefined)).toBe(cond);
    expect(combineFilterAst(undefined, undefined)).toBeUndefined();
    expect(filtersRecordToFilterAst({ a: '', b: [] })).toBeUndefined();

    const clamped = dataGridRequestToQuerySpec(
      makeReq({ start: -5, end: -6, filters: {}, search: '   ', groupBy: [] }),
    );
    expect(clamped.offset).toBe(0);
    expect(clamped.limit).toBe(1);
    expect(clamped.filter).toBeUndefined();
    expect(clamped.search).toBeUndefined();
    expect(clamped.groupBy).toBeUndefined();

    expect(toDataGridScalar(null)).toBeNull();
    expect(toDataGridScalar(undefined)).toBeNull();
    expect(toDataGridScalar(Number.NaN)).toBeNull();
    expect(toDataGridScalar(Infinity)).toBeNull();
    expect(toDataGridScalar(false)).toBe('false');
    expect(toDataGridScalar(new Date('2026-01-02T03:04:05.000Z'))).toBe('2026-01-02T03:04:05.000Z');
    expect(toDataGridScalar({ a: 1 })).toBeNull();
  });

  it('分组协议 groupBy/groupKey/expandedGroups 转发，结果映射全局 totals 与 groups', () => {
    const req = makeReq({ start: 0, end: 40, groupBy: ['status_category'], groupKey: undefined, expandedGroups: ['open'] });
    const spec = dataGridRequestToQuerySpec(req);
    expect(spec.groupBy).toEqual(['status_category']);
    expect(spec.expandedGroups).toEqual(['open']);

    const serverRes = {
      rows: [{ id: 'r1', title: 'Row 1', doneFlag: true, tags: ['x'] }],
      rowCount: 42,
      totals: { estimate: 6000 },
      groups: [{ key: 'open', value: 'open', count: 40, totals: { estimate: 1000 } }],
    };
    const mapped = queryResultToDataGridResult(serverRes, { doneFlag: 'done' });
    expect(mapped.rowCount).toBe(42);
    expect(mapped.totals).toEqual({ estimate: 6000 });
    expect(mapped.groups).toEqual([{ key: 'open', value: 'open', count: 40, totals: { estimate: 1000 } }]);
    expect(mapped.rows[0]).toEqual({ id: 'r1', title: 'Row 1', done: 'true', tags: null });

    const childMapped = queryResultToDataGridResult({ rows: [], rowCount: 0 });
    expect('groups' in childMapped).toBe(false);
    expect(childMapped.totals).toBeUndefined();
  });

  it('createTaskDataSource.getRows 发 POST 并透传结果；服务端 403 时 reject 而非吞掉', async () => {
    const serverBody = { rows: [{ id: 'a', title: 'A' }], rowCount: 1, totals: { estimate: null } };
    const okFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => serverBody })) as unknown as typeof fetch;
    const ds = createTaskDataSource({ fetchImpl: okFetch });
    const result = await ds.getRows(makeReq());
    expect(result.rowCount).toBe(1);
    expect(result.totals).toEqual({ estimate: null });
    expect(okFetch).toHaveBeenCalledTimes(1);
    const [url, init] = (okFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]! as [string, RequestInit];
    expect(url).toBe('/api/tasks/query');
    expect(init.method).toBe('POST');
    expect(init.signal).toBeDefined();

    const deniedFetch = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ error: 'forbidden' }) })) as unknown as typeof fetch;
    const deniedDs = createTaskDataSource({ fetchImpl: deniedFetch });
    await expect(deniedDs.getRows(makeReq())).rejects.toThrow('403');
  });
});
