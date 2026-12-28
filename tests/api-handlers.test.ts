import { createRequire } from 'node:module';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { DataGridRowsRequest } from '@pactor-pro/components';

const nodeRequire = createRequire(import.meta.url);
const markdownPath = createRequire(nodeRequire.resolve('@pactor-app/ui')).resolve('@pactor-app/markdown');
const prevMarkdownCacheEntry = nodeRequire.cache[markdownPath];
nodeRequire.cache[markdownPath] = {
  id: markdownPath,
  filename: markdownPath,
  loaded: true,
  exports: {
    CodeBlock: () => null,
    MarkdownDslComponent: () => null,
    registerCodeLanguages: () => {},
  },
} as unknown as NodeModule;
const { buildServerGroupedDisplay } = nodeRequire('@pactor-pro/components') as typeof import('@pactor-pro/components');

import { createTaskDataSource, dataGridRequestToQuerySpec } from '../packages/task-core/src/adapters/data-grid-adapter.js';
import { createKanbanOnItemChange } from '../packages/task-core/src/adapters/kanban-adapter.js';
import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { DEFAULT_SCHEME } from '../src/modules/server/presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from '../src/modules/server/query-fields';
import { createTaskHandlers } from '../src/modules/server/task-handlers';

interface QueryTestBody {
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  totals: Record<string, number | null>;
  summary: { total: number; completed: number; completionRate: number | null; segments: Record<string, number> };
}
const qb = (res: { body: unknown }): QueryTestBody => res.body as QueryTestBody;

function setup() {
  const db: TaskDatabase = openTaskDatabase(':memory:');
  const seeds = [
    { id: 't1', title: 'Alpha task', statusId: 'todo', statusCategory: 'todo', priority: 'high', estimate: 10, assigneeId: 'u-demo-1', dueDay: '2026-11-10' },
    { id: 't2', title: 'Beta task', statusId: 'active', statusCategory: 'active', priority: 'normal', estimate: 20, assigneeId: 'u-other', dueDay: '2026-11-11' },
    { id: 't3', title: 'Gamma task', statusId: 'review', statusCategory: 'review', priority: 'low', estimate: 30, assigneeId: 'u-demo-1', dueDay: '2026-11-12' },
    { id: 't4', title: 'Done task', statusId: 'done', statusCategory: 'done', priority: 'normal', estimate: 40, assigneeId: 'u-demo-1', dueDay: '2026-11-13' },
    { id: 't5', title: 'Canceled task', statusId: 'canceled', statusCategory: 'canceled', priority: 'low', estimate: 999, assigneeId: 'u-other', dueDay: '2026-11-14' },
  ];
  for (const s of seeds) seedTaskRow(db, s);
  const handlers = createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
    actor: { actorId: 'u-demo-1' },
  });
  return { db, handlers };
}

function inProcessFetch(handlers: ReturnType<typeof createTaskHandlers>): typeof fetch {
  return (async (url: unknown, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const path = String(url);
    const res = path.includes('/commands') ? handlers.handleCommand(body) : handlers.handleQuery(body);
    return { ok: res.status >= 200 && res.status < 300, status: res.status, json: async () => res.body } as Response;
  }) as typeof fetch;
}

afterEach(() => {
  delete process.env.TASK_DB_PATH;
});

afterAll(() => {
  if (prevMarkdownCacheEntry) {
    nodeRequire.cache[markdownPath] = prevMarkdownCacheEntry;
  } else {
    delete nodeRequire.cache[markdownPath];
  }
  const globalStore = globalThis as unknown as {
    __celerovaTaskDb?: { close(): void };
    __celerovaTaskHandlers?: unknown;
  };
  globalStore.__celerovaTaskDb?.close();
  delete globalStore.__celerovaTaskDb;
  delete globalStore.__celerovaTaskHandlers;
});

describe('任务查询/命令 Handler 与前端适配器闭环', () => {
  it('QuerySpec 经 SQL 执行返回全局 totals 与取消豁免口径 summary；currentUser 服务端解析且 SavedQuery 结果正确', async () => {
    const { db, handlers } = setup();
    const allRes = handlers.handleQuery({ limit: 200 });
    const all = qb(allRes);
    expect(allRes.status).toBe(200);
    expect(all.rowCount).toBe(5);
    expect(all.totals.estimate).toBe(1099); // 10+20+30+40+999，不受分页 limit 影响
    expect(all.summary).toEqual(expect.objectContaining({ total: 4, completed: 1, completionRate: 0.25 }));

    const ds = createTaskDataSource({ fetchImpl: inProcessFetch(handlers) });
    const req: DataGridRowsRequest = { start: 0, end: 2, sort: [{ key: 'title', dir: 'asc' }], filters: {}, search: '', signal: new AbortController().signal };
    const page = await ds.getRows(req);
    expect(page.rows).toHaveLength(2);
    expect(page.rowCount).toBe(5);
    expect(page.totals).toEqual({ estimate: 1099 });

    const mineSpec = dataGridRequestToQuerySpec(
      { start: 0, end: 200, sort: [], filters: {}, search: '', signal: new AbortController().signal },
      { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' },
    );
    const mineRes = handlers.handleQuery(mineSpec);
    const mine = qb(mineRes);
    expect(mineRes.status).toBe(200);
    expect(mine.rowCount).toBe(3);
    expect(mine.rows).toHaveLength(3);
    expect(mine.rows.every((r) => r.assigneeId === 'u-demo-1')).toBe(true);
    db.close();
  });

  it('越权/未知字段查询返回 403 并让 createTaskDataSource reject（不静默返回空表）', async () => {
    const { db, handlers } = setup();
    const denied = handlers.handleQuery({ filter: { kind: 'cond', fieldId: 'notAllowedField', op: 'eq', value: 1 } });
    expect(denied.status).toBe(403);
    const ds = createTaskDataSource({ fetchImpl: inProcessFetch(handlers) });
    const req: DataGridRowsRequest = { start: 0, end: 20, sort: [], filters: { notAllowedField: '1' }, search: '', signal: new AbortController().signal };
    await expect(ds.getRows(req)).rejects.toThrow();
    db.close();
  });

  it('服务端 groupBy 根请求返回 groups/count/totals，groupKey 子请求返回该组 rows 且能喂给 Pro buildServerGroupedDisplay', async () => {
    const { db, handlers } = setup();
    const ds = createTaskDataSource({ fetchImpl: inProcessFetch(handlers) });
    const rootReq: DataGridRowsRequest = {
      start: 0, end: 100, sort: [], filters: {}, search: '',
      signal: new AbortController().signal, groupBy: ['statusCategory'], expandedGroups: [],
    };
    const rootRes = await ds.getRows(rootReq);
    expect(rootRes.groups?.length).toBeGreaterThanOrEqual(4);
    expect(rootRes.totals?.estimate).toBe(1099);
    const todoGroup = rootRes.groups!.find((g) => g.key === 'todo')!;
    expect(todoGroup.count).toBe(1);

    const childRes = await ds.getRows({ ...rootReq, groupKey: 'todo' });
    expect(childRes.groups).toBeUndefined();
    expect(childRes.rows).toHaveLength(todoGroup.count);
    expect(childRes.rowCount).toBe(todoGroup.count);
    expect(childRes.rows.every((r) => r.statusCategory === 'todo')).toBe(true);

    const display = buildServerGroupedDisplay({
      rootGroups: rootRes.groups!,
      childGroups: {},
      groupRows: { todo: childRes.rows },
      groupBy: ['statusCategory'],
      collapsed: new Set(),
    });
    const todoIdx = display.findIndex((d) => d.kind === 'group' && d.groupKey === 'todo');
    expect(todoIdx).toBeGreaterThanOrEqual(0);
    expect(display[todoIdx]).toEqual(expect.objectContaining({ kind: 'group', groupKey: 'todo', serverCount: todoGroup.count }));
    expect(display[todoIdx + 1]).toEqual(expect.objectContaining({ kind: 'data', row: expect.objectContaining({ id: 't1' }) }));
    db.close();
  });

  it('task.move 命令成功改状态版本+1；非法状态跳转 422 reject；过期 expectedVersion 409 reject', async () => {
    const { db, handlers } = setup();
    const okRes = handlers.handleCommand({ type: 'task.move', itemId: 't1', targetColumnKey: 'active', expectedVersion: 1, additive: false });
    expect(okRes.status).toBe(200);

    const conflict = handlers.handleCommand({ type: 'task.move', itemId: 't1', targetColumnKey: 'review', expectedVersion: 1, additive: false });
    expect(conflict.status).toBe(409);

    const onItemChange = createKanbanOnItemChange({
      fetchImpl: inProcessFetch(handlers),
      getExpectedVersion: () => 1,
    });
    await expect(onItemChange({ itemId: 't1', columnKey: 'review', previousColumnKey: 'active', nextIndex: 0, kind: 'move' })).rejects.toThrow('409');

    // 当前 t1 已是状态 'active'；scheme-task 中 active->done 不在迁移矩阵，服务端守卫拒绝返回 422
    const illegal = handlers.handleCommand({ type: 'task.move', itemId: 't1', targetColumnKey: 'done', expectedVersion: 2, additive: false });
    expect(illegal.status).toBe(422);
    expect(illegal.body).toEqual(expect.objectContaining({ error: 'guard_rejected' }));
    db.close();
  });

  it('非字符串 groupKey / 非数组 groupBy 在 handler 与 route POST 层返回 400 而非 500', async () => {
    const { db, handlers } = setup();
    expect(handlers.handleQuery({ groupBy: ['statusCategory'], groupKey: 123 }).status).toBe(400);
    expect(handlers.handleQuery({ groupBy: ['statusCategory'], groupKey: null }).status).toBe(400);
    expect(handlers.handleQuery({ groupBy: 'statusCategory' }).status).toBe(400);
    db.close();

    process.env.TASK_DB_PATH = ':memory:';
    const { POST } = await import('../src/app/api/tasks/query/route');
    const res = await POST(new Request('http://localhost/api/tasks/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupBy: ['statusCategory'], groupKey: 123 }),
    }));
    expect(res.status).toBe(400);
    delete process.env.TASK_DB_PATH;
  });

  it('Next Route Handler 文件导出的 POST 可直接用 Web Request 调用（TASK_DB_PATH=:memory:）', async () => {
    process.env.TASK_DB_PATH = ':memory:';
    const { POST } = await import('../src/app/api/tasks/query/route');
    const res = await POST(new Request('http://localhost/api/tasks/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 5 }),
    }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Array.isArray(json.rows)).toBe(true);
    expect(json.rowCount).toBeGreaterThan(0);
    delete process.env.TASK_DB_PATH;
  });

  it('畸形标量值与畸形 AST 在 handler 层返回 400 invalid_query，而非 500 或 403', () => {
    const { db, handlers } = setup();
    const badFilters: unknown[] = [
      { kind: 'cond', fieldId: 'title', op: 'eq', value: {} },
      { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', {}] },
      { kind: 'cond', fieldId: 'dueDate', op: 'between', value: [{}, '2026-11-12'] },
      { kind: 'cond', fieldId: 'estimate', op: 'eq', value: Number.NaN },
      { kind: 'group', op: 'and', children: [null] },
      { kind: 'group', op: 'xor', children: [] },
      null,
    ];
    for (const filter of badFilters) {
      const res = handlers.handleQuery({ filter });
      expect(res.status).toBe(400);
      expect(res.body).toEqual({ error: 'invalid_query' });
    }
    expect(handlers.handleQuery({ filter: { kind: 'group', op: 'and', children: [] } }).status).toBe(200);
    expect(handlers.handleQuery({}).status).toBe(200);
    db.close();
  });

  it('POST /api/tasks/query 对 JSON 非对象标量、group children:[null] 与非法 op 返回 400 invalid_query', async () => {
    process.env.TASK_DB_PATH = ':memory:';
    const { POST } = await import('../src/app/api/tasks/query/route');
    const bodies = [
      { filter: { kind: 'cond', fieldId: 'title', op: 'eq', value: {} } },
      { filter: { kind: 'cond', fieldId: 'priority', op: 'in', value: ['a', {}] } },
      { filter: { kind: 'cond', fieldId: 'dueDate', op: 'between', value: [{}, 1] } },
      { filter: { kind: 'group', op: 'and', children: [null] } },
      { filter: { kind: 'group', op: 'xor', children: [] } },
    ];
    for (const body of bodies) {
      const res = await POST(new Request('http://localhost/api/tasks/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'invalid_query' });
    }
    delete process.env.TASK_DB_PATH;
  });
});
