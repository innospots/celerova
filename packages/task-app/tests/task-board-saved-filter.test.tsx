// @vitest-environment jsdom
import { __resetForTests } from '@pactor-pro/license';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskBoardView } from '../src/frontend/components/TaskBoardView';

interface Call { url: string; method: string; body?: Record<string, unknown> }

beforeEach(() => {
  __resetForTests();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('TaskBoardView 集成过滤标签面板应用保存筛选', () => {
  it('点击过滤标签后按保存条件重新查询看板并显示当前过滤标签提示', async () => {
    const calls: Call[] = [];
    const rows = [
      { id: 't-high', title: '高优任务', typeId: 'Task', projectId: 'proj-default', statusCategory: 'todo', statusId: 'todo', priority: 'high', version: 1, labelIds: [] },
      { id: 't-norm', title: '普通任务', typeId: 'Task', projectId: 'proj-default', statusId: 'todo', statusCategory: 'todo', priority: 'normal', version: 1, labelIds: [] },
    ];
    const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
    if (method === 'GET' && url.endsWith('/runs')) {
      return { ok: true, status: 200, json: async () => ({ runs: [], activeRun: null }) } as Response;
    }
    if (method === 'GET' && url.endsWith('/agent-profiles')) {
      return { ok: true, status: 200, json: async () => ({ profiles: [] }) } as Response;
    }
    if (method === 'GET' && (url.endsWith('/artifacts') || url.endsWith('/reviews'))) {
      return { ok: true, status: 200, json: async () => ({ artifacts: [], reviews: [] }) } as Response;
    }
      const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
      calls.push({ url, method, body });

      if (url === '/api/tasks/query' && method === 'POST') {
        const hasHigh = JSON.stringify(body?.filter ?? {}).includes('"value":"high"');
        const filtered = hasHigh ? [rows[0]] : rows;
        return { ok: true, status: 200, json: async () => ({ rows: filtered, rowCount: filtered.length, summary: { total: filtered.length, completed: 0, completionRate: 0, segments: { todo: filtered.length } } }) } as Response;
      }
      if (url === '/api/v1/fields' || url.startsWith('/api/v1/labels') || url === '/api/v1/members' || url === '/api/v1/navigation') {
        return { ok: true, status: 200, json: async () => ({ fields: [], labels: [], members: [], entries: [] }) } as Response;
      }
      if (url === '/api/v1/saved-queries') {
        return {
          ok: true, status: 200,
          json: async () => ({
            savedQueries: [{
              id: 'sq-high', name: '只看高优筛选', share: 'personal', version: 1, canEdit: true,
              filter: { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' }, sort: [], groupBy: [],
              health: { valid: true, issues: [] },
            }],
          }),
        } as Response;
      }
      if (url === '/api/v1/saved-queries/sq-high') {
        return {
          ok: true, status: 200,
          json: async () => ({
            savedQuery: {
              id: 'sq-high', name: '只看高优筛选', filter: { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' }, sort: [],
              health: { valid: true, issues: [] },
            },
          }),
        } as Response;
      }
      if (method === 'GET' && (url.endsWith('/children') || url.endsWith('/relations'))) {
      return { ok: true, status: 200, json: async () => ({ items: [], summary: { totalCount: 0, doneCount: 0, completionRate: null }, dependencies: [], dependents: [], related: [], unmetDependencyCount: 0, dependencyBlocked: false, hasHiddenDependencies: false }) } as Response;
    }
    if (method === 'GET' && url.startsWith('/api/v1/tasks?')) {
      return { ok: true, status: 200, json: async () => ({ rows: [], rowCount: 0 }) } as Response;
    }
    if (method === 'GET' && /^\/api\/v1\/tasks\/[^/]+$/.test(url)) {
      return { ok: true, status: 200, json: async () => ({ task: { id: url.split('/').pop(), version: 1, parentId: null } }) } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
    });

    render(<TaskBoardView fetcher={fetcher} />);
    await screen.findByTestId('saved-query-nav-panel');
    await waitFor(() => expect(document.querySelectorAll('[data-card-id]').length).toBe(2));

    const sqBtn = await screen.findByRole('button', { name: '只看高优筛选' });
    fireEvent.click(sqBtn);

    await waitFor(() => expect(document.querySelectorAll('[data-card-id]').length).toBe(1));
    expect(document.querySelector('[data-card-id="t-high"]')).not.toBeNull();
    expect(calls.some((c) => c.url === '/api/tasks/query' && JSON.stringify(c.body?.filter ?? {}).includes('"fieldId":"priority"'))).toBe(true);
  });
});
