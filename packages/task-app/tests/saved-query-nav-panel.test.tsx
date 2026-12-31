// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { SavedQueryNavPanel } from '../src/frontend/components/SavedQueryNavPanel';

interface Call { url: string; method: string; body?: Record<string, unknown> }

function makeNavFetcher(opts?: { savedHealthy?: boolean }) {
  const calls: Call[] = [];
  const healthy = opts?.savedHealthy !== false;
  let entries: Array<Record<string, unknown>> = [
    { id: 'nav-dim-prio', kind: 'dimension', refId: '', fieldId: 'priority', title: '优先级', version: 1, broken: false, resolvedLabel: '优先级' },
  ];
  const saved = [
    {
      id: 'sq-1', name: '我的高优筛选', share: 'personal', version: 1, canEdit: true,
      filter: { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' }, sort: [{ fieldId: 'dueDate', direction: 'asc' }], groupBy: [],
      health: { valid: healthy, issues: healthy ? [] : ['inactive-option:fld_x:old'] },
    },
    {
      id: 'sq-2', name: '团队健康筛选', share: 'team', version: 1, canEdit: false,
      filter: { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'todo' }, sort: [], groupBy: [],
      health: { valid: true, issues: [] },
    },
  ];

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url === '/api/v1/navigation' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ entries }) } as Response;
    }
    if (url === '/api/v1/navigation' && method === 'POST') {
      const kind = String(body?.kind);
      const exists = entries.some((e) => e.kind === kind && e.fieldId === (body?.fieldId ?? '') && e.refId === (body?.refId ?? ''));
      if (!exists) {
        const id = `nav-new-${entries.length + 1}`;
        entries.push({
          id, kind, refId: String(body?.refId ?? ''), fieldId: String(body?.fieldId ?? ''), title: body?.fieldId ? '负责人' : '我的高优筛选',
          version: 1, broken: false, resolvedLabel: '负责人',
        });
      }
      return { ok: true, status: 200, json: async () => ({ entry: entries[entries.length - 1] }) } as Response;
    }
    if (url.match(/^\/api\/v1\/navigation\/[^/]+$/) && method === 'DELETE') {
      const id = url.split('/').pop()!;
      entries = entries.filter((e) => e.id !== id);
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    }
    if (url === '/api/v1/navigation/dimension-values?fieldId=priority' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ fieldId: 'priority', groups: [{ key: 'high', value: 'high', label: '高', count: 3 }, { key: '__empty__', value: null, label: '未设置', count: 2 }] }) } as Response;
    }
    if (url === '/api/v1/saved-queries' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ savedQueries: saved }) } as Response;
    }
    if (url === '/api/v1/saved-queries' && method === 'POST') {
      const sq = { ...saved[0], id: 'sq-new', name: body?.name, share: body?.share };
      return { ok: true, status: 201, json: async () => ({ savedQuery: sq }) } as Response;
    }
    if (url === '/api/v1/saved-queries/sq-1' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ savedQuery: saved[0] }) } as Response;
    }
    if (url === '/api/v1/saved-queries/sq-2' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ savedQuery: saved[1] }) } as Response;
    }
    if (url.match(/^\/api\/v1\/saved-queries\/[^/]+$/) && method === 'DELETE') {
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => {
  cleanup();
  toastManager.close();
});

describe('SavedQueryNavPanel 过滤标签与固定导航面板', () => {
  it('保存当前筛选并固定到导航、应用健康筛选回调、点击维度值映射过滤条件、取消固定', async () => {
    const { fetcher, calls } = makeNavFetcher();
    const onApplySpec = vi.fn();
    render(<><Toaster /><SavedQueryNavPanel activeFilter={{ kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'todo' }} onApplySpec={onApplySpec} fetcher={fetcher} /></>);

    await screen.findByTestId('saved-query-nav-panel');
    await waitFor(() => expect(document.querySelector('[data-sq-id="sq-1"]')).not.toBeNull());

    // 保存当前筛选表单
    fireEvent.click(screen.getByRole('button', { name: '保存当前筛选' }));
    fireEvent.change(screen.getByLabelText('过滤标签名称'), { target: { value: '本周待办过滤' } });
    fireEvent.click(screen.getByRole('button', { name: '保存过滤标签' }));
    await screen.findByText('过滤标签已保存');
    const postSQ = calls.find((c) => c.url === '/api/v1/saved-queries' && c.method === 'POST');
    expect(postSQ?.body).toMatchObject({ name: '本周待办过滤', share: 'personal' });
    expect(postSQ?.body?.filter).toEqual({ kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'todo' });
    // 默认勾选固定到导航 -> 也发了 pin POST kind savedQuery
    expect(calls.some((c) => c.url === '/api/v1/navigation' && c.method === 'POST' && c.body?.kind === 'savedQuery')).toBe(true);

    // 应用健康团队筛选 sq-2（从过滤标签库）
    const sq2Row = document.querySelector('[data-sq-id="sq-2"]') as HTMLElement;
    fireEvent.click(within(sq2Row).getByRole('button', { name: '团队健康筛选' }));
    await waitFor(() => expect(onApplySpec).toHaveBeenCalledWith(expect.objectContaining({
      filter: { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'todo' },
    }), '团队健康筛选'));

    // 展开已固定的优先级维度 -> 点击「高（3）」值按钮映射 eq 条件；再展开点击未设置映射 empty
    const dimEntry = document.querySelector('[data-nav-entry="nav-dim-prio"]') as HTMLElement;
    fireEvent.click(within(dimEntry).getByRole('button', { name: '优先级' }));
    await waitFor(() => expect(document.querySelector('[data-dim-value="high"]')).not.toBeNull());
    fireEvent.click(within(document.querySelector('[data-dim-value="high"]') as HTMLElement).getByRole('button'));
    expect(onApplySpec).toHaveBeenLastCalledWith(expect.objectContaining({
      filter: { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'high' },
    }), expect.stringContaining('高'));

    // 取消固定维度
    const unpinBtn = within(dimEntry).getByRole('button', { name: '取消固定' });
    expect(unpinBtn.textContent).toBe('');
    expect(unpinBtn.querySelector('svg')).not.toBeNull();
    expect(unpinBtn.closest('.saved-query-item-head')?.contains(within(dimEntry).getByRole('button', { name: '优先级' }))).toBe(true);
    fireEvent.click(unpinBtn);
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/navigation/nav-dim-prio')).toBe(true));
  });

  it('配置失效的过滤标签禁止应用并展示原因与失效徽标', async () => {
    const { fetcher } = makeNavFetcher({ savedHealthy: false });
    const onApplySpec = vi.fn();
    const { container } = render(<><Toaster /><SavedQueryNavPanel activeFilter={undefined} onApplySpec={onApplySpec} fetcher={fetcher} /></>);

    await waitFor(() => expect(document.querySelector('[data-sq-id="sq-1"]')).not.toBeNull());
    expect(screen.getAllByText('配置失效').length).toBeGreaterThanOrEqual(1);

    const sq1Row = document.querySelector('[data-sq-id="sq-1"]') as HTMLElement;
    fireEvent.click(within(sq1Row).getByRole('button', { name: '我的高优筛选' }));
    await waitFor(() => {
      const errorToasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="error"]'));
      expect(errorToasts.some((el) => el.textContent?.includes('配置已失效'))).toBe(true);
    });
    expect(container.querySelector('[data-slot="message"]')).toBeTruthy();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(onApplySpec).not.toHaveBeenCalled();
  });

  it('删除过滤标签使用 Popconfirm，确认后才发送 DELETE', async () => {
    const { fetcher, calls } = makeNavFetcher();
    render(<><Toaster /><SavedQueryNavPanel activeFilter={undefined} onApplySpec={vi.fn()} fetcher={fetcher} /></>);

    const sq1Row = await waitFor(() => {
      const el = document.querySelector('[data-sq-id="sq-1"]') as HTMLElement;
      expect(el).toBeTruthy();
      return el;
    });

    const pinBtn = within(sq1Row).getByRole('button', { name: '固定' });
    const deleteBtn = within(sq1Row).getAllByRole('button', { name: '删除' }).find((el) => el.tagName === 'BUTTON')!;
    expect(pinBtn.textContent).toBe('');
    expect(pinBtn.querySelector('svg')).not.toBeNull();
    expect(deleteBtn.textContent).toBe('');
    expect(deleteBtn.querySelector('svg')).not.toBeNull();
    const head = sq1Row.querySelector('.saved-query-item-head') as HTMLElement;
    expect(head).toBeTruthy();
    expect(head.contains(within(sq1Row).getByRole('button', { name: '我的高优筛选' }))).toBe(true);
    expect(head.contains(pinBtn)).toBe(true);
    expect(head.contains(deleteBtn)).toBe(true);

    fireEvent.click(deleteBtn);
    const pcTitle = document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement;
    expect(pcTitle?.textContent).toContain('我的高优筛选');
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('saved-queries'))).toBe(false);

    const pcBox = pcTitle.closest('[data-slot="popover-content"]') as HTMLElement;
    fireEvent.click(within(pcBox).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/v1/saved-queries/sq-1')).toBe(true));
  });
});
