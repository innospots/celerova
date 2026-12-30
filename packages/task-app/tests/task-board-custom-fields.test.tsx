// @vitest-environment jsdom
import { __resetForTests } from '@pactor-pro/license';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { TaskBoardView } from '../src/frontend/components/TaskBoardView';

interface RecordedCall { url: string; method: string; body?: Record<string, unknown> }

const seedRow = {
  id: 't-custom-1', title: '自定义字段任务', code: 'T-1', typeId: 'Bug', projectId: 'proj-default',
  statusId: 'todo', statusCategory: 'todo', priority: 'high', version: 2, fld_env: 'prod',
};

function makeBoardFetcher() {
  const calls: RecordedCall[] = [];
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
      return {
        ok: true, status: 200,
        json: async () => ({ rows: [seedRow], rowCount: 1, summary: { total: 1, completed: 0, completionRate: 0, segments: { todo: 1 } } }),
      } as Response;
    }
    if (url.startsWith('/api/v1/fields') && method === 'GET') {
      return {
        ok: true, status: 200,
        json: async () => ({
          fields: [
            { fieldId: 'fld_env', key: 'env', label: '部署环境', valueType: 'enum', cardinality: 'single', lifecycle: 'active', capabilities: { filter: true, sort: true, group: true }, options: [{ value: 'prod', label: '生产', active: true }, { value: 'staging', label: '预发', active: true }] },
            { fieldId: 'fld_extra', key: 'extra', label: '补充说明', valueType: 'text', cardinality: 'single', lifecycle: 'active' },
            { fieldId: 'fld_task_only', key: 'taskOnly', label: '任务专属字段', valueType: 'text', cardinality: 'single', lifecycle: 'active' },
          ],
        }),
      } as Response;
    }
    if (url === '/api/v1/members' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ members: [{ id: 'u-1', name: '演示管理员' }] }) } as Response;
    }
    if (url === '/api/v1/task-types/Bug/fields' && method === 'GET') {
      return {
        ok: true, status: 200,
        json: async () => ({ typeId: 'Bug', bindings: [{ fieldId: 'fld_env', required: true, sortOrder: 10 }, { fieldId: 'fld_extra', required: false, sortOrder: 20 }] }),
      } as Response;
    }
    if (url === '/api/v1/task-types/Task/fields' && method === 'GET') {
      return {
        ok: true, status: 200,
        json: async () => ({ typeId: 'Task', bindings: [{ fieldId: 'fld_task_only', required: false, sortOrder: 10 }] }),
      } as Response;
    }
    if (url === '/api/v1/tasks' && method === 'POST') {
      return { ok: true, status: 201, json: async () => ({ task: { id: 't-new-1', version: 1, statusCategory: 'todo', ...body } }) } as Response;
    }
    if (url === '/api/v1/tasks/t-custom-1' && method === 'PATCH') {
      const data = ((body?.patch as Record<string, unknown>)?.data ?? {}) as Record<string, unknown>;
      return { ok: true, status: 200, json: async () => ({ task: { ...seedRow, ...data, version: 3 } }) } as Response;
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
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  });
  return { fetcher, calls };
}

beforeEach(() => {
  __resetForTests();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  toastManager.close();
  vi.restoreAllMocks();
  window.history.pushState(null, '', '/');
});

describe('TaskBoardView 任务深链', () => {
  it('URL 带 ?taskId= 时自动拉取并打开对应任务详情', async () => {
    const { fetcher } = makeBoardFetcher();
    const wrapped = async (url: string, init?: RequestInit): Promise<Response> => {
      if (url === '/api/v1/tasks/t-deep-only') {
        return {
          ok: true, status: 200,
          json: async () => ({ task: { ...seedRow, id: 't-deep-only', title: '深链目标任务' } }),
        } as Response;
      }
      return fetcher(url, init);
    };
    window.history.pushState(null, '', '/tasks/board?taskId=t-deep-only');
    render(<><Toaster /><TaskBoardView fetcher={wrapped} /></>);
    await screen.findByText('深链目标任务');
    await screen.findByTestId('detail-custom-fields');
  });
});

describe('TaskBoardView 字段字典驱动的创建与详情自定义属性', () => {
  it('新建面板按类型绑定过滤自定义字段；提交 data 只包含已填写的自定义值', async () => {
    const { fetcher, calls } = makeBoardFetcher();
    render(<><Toaster /><TaskBoardView fetcher={fetcher} /></>);

    await screen.findByText('任务视图');
    fireEvent.click(within(screen.getByTestId('open-create-task')).getByRole('button'));
    expect(screen.getByTestId('create-task-dialog')).toBeTruthy();
    expect(screen.getByTestId('create-task-panel').closest('[data-slot="dialog-content"]')).toBeTruthy();
    expect(screen.getByTestId('task-board-view').contains(screen.getByTestId('create-task-panel'))).toBe(false);

    const bugRadio = within(screen.getByTestId('create-type-segmented')).getByRole('radio', { name: 'Bug' });
    fireEvent.click(bugRadio);
    expect(bugRadio.getAttribute('aria-checked')).toBe('true');
    await waitFor(() => {
      expect(document.querySelector('[data-custom-field="fld_env"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-custom-field="fld_extra"]')).not.toBeNull();
    expect(document.querySelector('[data-custom-field="fld_task_only"]')).toBeNull();

    const extraInput = document.querySelector('[data-custom-field="fld_extra"] input') as HTMLInputElement;
    fireEvent.change(extraInput, { target: { value: '补充说明文字' } });
    fireEvent.change(screen.getByLabelText('任务标题'), { target: { value: '面板新建的缺陷' } });
    fireEvent.click(screen.getByRole('button', { name: '创建任务' }));

    await screen.findByText('任务已创建');
    await waitFor(() => expect(screen.queryByTestId('create-task-dialog')).toBeNull());
    const post = calls.find((c) => c.url === '/api/v1/tasks' && c.method === 'POST');
    expect(post).toBeTruthy();
    expect(post!.body).toMatchObject({ title: '面板新建的缺陷', typeId: 'Bug' });
    expect(post!.body?.data).toEqual({ fld_extra: '补充说明文字' });
  });

  it('详情展示适用自定义字段并 PATCH 仅提交被修改的键与 expectedVersion', async () => {
    const { fetcher, calls } = makeBoardFetcher();
    render(<><Toaster /><TaskBoardView fetcher={fetcher} /></>);

    const card = await waitFor(() => {
      const el = document.querySelector('[data-card-id="t-custom-1"]');
      expect(el).not.toBeNull();
      return el as HTMLElement;
    });
    fireEvent.click(card.querySelector('button')!);

    await waitFor(() => {
      expect(document.querySelector('#detail-custom-fields, [data-testid="detail-custom-fields"]')).not.toBeNull();
      expect(document.querySelector('[data-custom-field="fld_env"]')).not.toBeNull();
    });
    expect(document.querySelector('[data-custom-field="fld_task_only"]')).toBeNull();

    const extraInput = document.querySelector('[data-custom-field="fld_extra"] input') as HTMLInputElement;
    fireEvent.change(extraInput, { target: { value: '生产环境复现日志' } });
    fireEvent.click(within(screen.getByTestId('save-custom-fields')).getByRole('button'));

    await screen.findByText('自定义属性已保存');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url === '/api/v1/tasks/t-custom-1');
    expect(patch).toBeTruthy();
    expect(patch!.body).toEqual({ expectedVersion: 2, patch: { data: { fld_extra: '生产环境复现日志' } } });
  });
});
