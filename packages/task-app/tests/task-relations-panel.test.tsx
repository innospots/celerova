// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { TaskRelationsPanel } from '../src/frontend/components/TaskRelationsPanel';

interface Call { url: string; method: string; body?: Record<string, unknown> }

function makeRelationFetcher() {
  const calls: Call[] = [];
  const tasks: Record<string, Record<string, unknown>> = {
    't-1': { id: 't-1', code: 'T-1', title: '主任务', version: 1, parentId: null, statusCategory: 'todo', projectId: 'proj-default' },
    'p-1': { id: 'p-1', code: 'T-0', title: '父任务候选甲', version: 1, parentId: null, statusCategory: 'todo', projectId: 'proj-default' },
    'c-1': { id: 'c-1', code: 'T-2', title: '已有子任务', version: 1, parentId: 't-1', statusCategory: 'done', projectId: 'proj-default' },
    'd-1': { id: 'd-1', code: 'T-3', title: '前置任务丁', version: 1, parentId: null, statusCategory: 'todo', projectId: 'proj-default' },
    'cycle-target': { id: 'cycle-target', code: 'T-9', title: '成环依赖目标', version: 1, parentId: null, statusCategory: 'todo', projectId: 'proj-default' },
  };
  const rels: Array<{ id: string; source_task_id: string; target_task_id: string; type: string; version: number }> = [];
  let seq = 0;

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url.startsWith('/api/v1/tasks?') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ rows: Object.values(tasks), rowCount: Object.keys(tasks).length }) } as Response;
    }
    if (url.endsWith('/parent') && method === 'PUT') {
      const t = tasks['t-1']!;
      t.parentId = body?.parentId ?? null;
      t.version = Number(t.version) + 1;
      return { ok: true, status: 200, json: async () => ({ task: t }) } as Response;
    }
    if (url.endsWith('/children') && method === 'GET') {
      const items = Object.values(tasks).filter((x) => x.parentId === 't-1');
      const done = items.filter((x) => x.statusCategory === 'done').length;
      return { ok: true, status: 200, json: async () => ({ items, summary: { totalCount: items.length, doneCount: done, completionRate: items.length ? done / items.length : null } }) } as Response;
    }
    if (url.endsWith('/relations') && method === 'GET') {
      const deps = rels.filter((r) => r.source_task_id === 't-1').map((r) => ({ relationId: r.id, relationVersion: r.version, type: r.type, taskId: r.target_task_id, code: tasks[r.target_task_id]?.code, title: tasks[r.target_task_id]?.title, statusCategory: 'todo' }));
      const unmet = deps.length;
      return { ok: true, status: 200, json: async () => ({ dependencies: deps, dependents: [], related: [], unmetDependencyCount: unmet, dependencyBlocked: unmet > 0, hasHiddenDependencies: false }) } as Response;
    }
    if (url.endsWith('/relations') && method === 'POST') {
      if (body?.targetTaskId === 'cycle-target') {
        return { ok: false, status: 422, json: async () => ({ error: 'guard_rejected', reason: 'dependency_cycle_detected' }) } as Response;
      }
      seq += 1;
      const rel = { id: `rel-${seq}`, source_task_id: 't-1', target_task_id: String(body?.targetTaskId ?? ''), type: String(body?.type ?? 'depends_on'), version: 1 };
      rels.push(rel);
      return { ok: true, status: 201, json: async () => ({ relation: rel, created: true }) } as Response;
    }
    if (url.includes('/relations/') && method === 'DELETE') {
      const rid = url.split('/').pop()!;
      const idx = rels.findIndex((r) => r.id === rid);
      if (idx >= 0) rels.splice(idx, 1);
      return { ok: true, status: 200, json: async () => ({ ok: true, id: rid }) } as Response;
    }
    const m = /^\/api\/v1\/tasks\/([^/?]+)$/.exec(url);
    if (m && method === 'GET') {
      const t = tasks[m[1]!];
      return { ok: !!t, status: t ? 200 : 404, json: async () => (t ? { task: t } : { error: 'not_found' }) } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => {
  cleanup();
  toastManager.close();
});

describe('TaskRelationsPanel 父子与依赖面板（Pactor 组件）', () => {
  it('设置与清除父任务、子任务列表点击切换回调', async () => {
    const { fetcher, calls } = makeRelationFetcher();
    const onSelectTask = vi.fn();
    render(<><Toaster /><TaskRelationsPanel taskId="t-1" fetcher={fetcher} onSelectTask={onSelectTask} /></>);

    await screen.findByTestId('task-relations-panel');
    await waitFor(() => expect(document.querySelector('[data-candidate-parent="p-1"]')).not.toBeNull());

    // 初始已有 1 个子任务 c-1
    expect(document.querySelector('[data-child-task="c-1"]')).not.toBeNull();
    fireEvent.click(within(document.querySelector('[data-child-task="c-1"]') as HTMLElement).getByRole('button'));
    expect(onSelectTask).toHaveBeenCalledWith('c-1');

    // 点击候选父任务按钮设置父任务
    fireEvent.click(within(document.querySelector('[data-candidate-parent="p-1"]') as HTMLElement).getByRole('button'));
    await screen.findByText('父任务已更新');
    const putCall = calls.find((c) => c.method === 'PUT' && c.url.endsWith('/parent'));
    expect(putCall?.body).toMatchObject({ parentId: 'p-1', expectedVersion: 1 });

    // 清除父任务
    await screen.findByRole('button', { name: '清除父任务' });
    fireEvent.click(screen.getByRole('button', { name: '清除父任务' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PUT' && c.url.endsWith('/parent')).pop()?.body?.parentId).toBeNull());
  });

  it('添加依赖、成环报错提示、移除关系', async () => {
    const { fetcher, calls } = makeRelationFetcher();
    const { container } = render(<><Toaster /><TaskRelationsPanel taskId="t-1" fetcher={fetcher} /></>);

    await waitFor(() => expect(document.querySelector('[data-add-relation-candidate="d-1"]')).not.toBeNull());

    fireEvent.click(within(document.querySelector('[data-add-relation-candidate="d-1"]') as HTMLElement).getByRole('button'));
    await screen.findByText('关系已添加');
    expect(calls.some((c) => c.method === 'POST' && c.url.endsWith('/relations') && c.body?.targetTaskId === 'd-1' && c.body?.type === 'depends_on')).toBe(true);
    await waitFor(() => expect(screen.getByText('前置未完成 1 项')).toBeTruthy());

    // 移除刚加的关系
    const relDiv = document.querySelector('[data-relation-id]') as HTMLElement;
    fireEvent.click(within(relDiv).getAllByRole('button', { name: '移除关系' }).find((el) => el.tagName === 'BUTTON')!);
    const pcBox = (document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement)?.closest('[data-slot="popover-content"]') as HTMLElement;
    expect(pcBox).toBeTruthy();
    fireEvent.click(within(pcBox).getByRole('button', { name: '移除' }));
    await screen.findByText('关系已移除');
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/relations/rel-1'))).toBe(true);

    // 点击成环候选 -> Message error toast 展示后端 dependency_cycle_detected
    fireEvent.click(within(document.querySelector('[data-add-relation-candidate="cycle-target"]') as HTMLElement).getByRole('button'));
    await waitFor(() => {
      const errorToasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="error"]'));
      expect(errorToasts.some((el) => el.textContent?.includes('dependency_cycle_detected'))).toBe(true);
    });
    expect(container.querySelector('[data-slot="message"]')).toBeTruthy();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
});
