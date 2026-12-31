// @vitest-environment jsdom
import { __resetForTests } from '@pactor-pro/license';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { LabelDictionaryCard } from '../src/frontend/components/LabelDictionaryCard';
import { TaskBoardView } from '../src/frontend/components/TaskBoardView';

interface LabelRec { id: string; name: string; colorToken: string; lifecycle: string; version: number; taskCount: number }
interface TaskRec {
  id: string; title: string; typeId: string; projectId: string; statusId: string; statusCategory: string;
  priority: string; version: number; ownerId: string | null; assigneeId: string | null; dueDate: string | null; labelIds: string[];
}

interface Call { url: string; method: string; body?: Record<string, unknown> }

function makeLabelBoardFetcher() {
  const calls: Call[] = [];
  const labels: LabelRec[] = [
    { id: 'lbl-bug', name: 'Bug标签', colorToken: 'rose', lifecycle: 'active', version: 1, taskCount: 1 },
    { id: 'lbl-urgent', name: '紧急', colorToken: 'amber', lifecycle: 'active', version: 1, taskCount: 0 },
  ];
  const tasks: TaskRec[] = [
    { id: 't-1', title: '带标签任务一', typeId: 'Task', projectId: 'proj-default', statusId: 'todo', statusCategory: 'todo', priority: 'normal', version: 1, ownerId: 'u-1', assigneeId: 'u-1', dueDate: null, labelIds: ['lbl-bug'] },
    { id: 't-2', title: '普通任务二', typeId: 'Task', projectId: 'proj-default', statusId: 'todo', statusCategory: 'todo', priority: 'normal', version: 1, ownerId: 'u-1', assigneeId: null, dueDate: null, labelIds: [] },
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
      if (Array.isArray(body?.groupBy) && (body!.groupBy as string[]).includes('labelIds')) {
        return {
          ok: true, status: 200,
          json: async () => ({
            rows: [], rowCount: 2, groups: [
              { key: 'lbl-bug', value: 'lbl-bug', label: 'Bug标签', count: 1, totals: { estimate: null } },
            ],
          }),
        } as Response;
      }
      // 模拟 labelIds eq 过滤
      const filterStr = JSON.stringify(body?.filter ?? {});
      const m = /"fieldId":"labelIds","op":"eq","value":"([^"]+)"/.exec(filterStr);
      const rows = m ? tasks.filter((t) => t.labelIds.includes(m[1]!)) : tasks;
      return { ok: true, status: 200, json: async () => ({ rows, rowCount: rows.length, summary: { total: rows.length, completed: 0, completionRate: 0, segments: { todo: rows.length } } }) } as Response;
    }
    if (url.startsWith('/api/v1/fields') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ fields: [] }) } as Response;
    }
    if (url === '/api/v1/members') {
      return { ok: true, status: 200, json: async () => ({ members: [{ id: 'u-1', name: '管理员' }, { id: 'u-2', name: '小明' }] }) } as Response;
    }
    if (url.startsWith('/api/v1/labels') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ labels: labels.filter((l) => url.includes('includeArchived=true') || l.lifecycle === 'active') }) } as Response;
    }
    if (url === '/api/v1/labels' && method === 'POST') {
      const rec: LabelRec = { id: `lbl-new-${labels.length}`, name: String(body?.name), colorToken: String(body?.colorToken ?? 'gray'), lifecycle: 'active', version: 1, taskCount: 0 };
      labels.push(rec);
      return { ok: true, status: 201, json: async () => ({ label: rec }) } as Response;
    }
    if (url.match(/^\/api\/v1\/labels\/[^/]+$/) && method === 'PATCH') {
      const id = url.split('/').pop()!;
      const idx = labels.findIndex((l) => l.id === id)!;
      labels[idx] = { ...labels[idx]!, lifecycle: String(body?.lifecycle ?? labels[idx]!.lifecycle), version: labels[idx]!.version + 1 };
      return { ok: true, status: 200, json: async () => ({ label: labels[idx] }) } as Response;
    }
    if (url.startsWith('/api/v1/task-types/')) {
      return { ok: true, status: 200, json: async () => ({ typeId: 'Task', bindings: [] }) } as Response;
    }
    if (url.match(/^\/api\/v1\/tasks\/[^/]+\/labels$/) && method === 'PUT') {
      const tid = url.split('/')[4]!;
      const t = tasks.find((x) => x.id === tid)!;
      t.labelIds = (body?.labelIds as string[]).slice();
      t.version += 1;
      return { ok: true, status: 200, json: async () => ({ task: t, labels: labels.filter((l) => t.labelIds.includes(l.id)) }) } as Response;
    }
    if (url.match(/^\/api\/v1\/tasks\/[^/]+$/) && method === 'GET') {
      const tid = url.split('/').pop()!;
      const t = tasks.find((x) => x.id === tid)!;
      return { ok: true, status: 200, json: async () => ({ task: t }) } as Response;
    }
    if (url.match(/^\/api\/v1\/tasks\/[^/]+$/) && method === 'PATCH') {
      const tid = url.split('/').pop()!;
      const t = tasks.find((x) => x.id === tid)!;
      Object.assign(t, body?.patch ?? {});
      t.version += 1;
      return { ok: true, status: 200, json: async () => ({ task: t }) } as Response;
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

describe('LabelDictionaryCard 与看板标签/执行信息编辑', () => {
  it('LabelDictionaryCard 创建标签与归档切换（Pactor 组件）', async () => {
    const { fetcher, calls } = makeLabelBoardFetcher();
    render(<><Toaster /><LabelDictionaryCard fetcher={fetcher} /></>);
    await waitFor(() => expect(screen.getByText('Bug标签')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '新建标签' }));
    const createDialog = await screen.findByTestId('label-create-dialog');
    expect(createDialog.getAttribute('data-slot')).toBe('dialog-content');
    fireEvent.change(within(createDialog).getByLabelText('新标签名称'), { target: { value: '性能优化' } });
    expect(within(createDialog).getByText('标签颜色', { selector: '.ms-label' })).toBeTruthy();
    const colorTrigger = document.getElementById('label-new-color') as HTMLElement;
    expect(colorTrigger.getAttribute('data-slot')).toBe('colorpicker-trigger');
    fireEvent.click(colorTrigger);
    const presetsBox = await screen.findByRole('group', { name: '预设颜色' });
    fireEvent.click(within(presetsBox).getByRole('button', { name: '#2b7fff' }));
    expect(within(createDialog).getByText('已选：蓝色')).toBeTruthy();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(within(createDialog).getByRole('button', { name: '确认新建' }));
    await screen.findByText('性能优化');
    await waitFor(() => expect(screen.queryByTestId('label-create-dialog')).toBeNull());
    const post = calls.find((c) => c.url === '/api/v1/labels' && c.method === 'POST');
    expect(post?.body).toMatchObject({ name: '性能优化', colorToken: 'sky' });

    const newRow = document.querySelector('[data-label-row="lbl-new-2"]') as HTMLElement;
    const archiveBtn = within(newRow).getByRole('button', { name: '归档' });
    expect(archiveBtn.textContent).toBe('');
    expect(archiveBtn.querySelector('svg')).not.toBeNull();
    expect(archiveBtn.className).toContain('label-row-action');
    fireEvent.click(archiveBtn);
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH' && c.url.includes('lbl-new-2') && c.body?.lifecycle === 'archived')).toBe(true));
  });

  it('看板卡片显示彩色标签名、标签筛选过滤、详情标签勾选保存与快捷新建、执行优先级编辑保存', async () => {
    const { fetcher, calls } = makeLabelBoardFetcher();
    render(<><Toaster /><TaskBoardView fetcher={fetcher} /></>);

    await waitFor(() => {
      const card = document.querySelector('[data-card-id="t-1"]');
      expect(card).not.toBeNull();
      expect(card!.textContent).toContain('Bug标签');
    });

    // 标签筛选 Segmented 选择 Bug标签 -> 查询带 labelIds 条件且只显示 t-1
    const filterSeg = screen.getByTestId('label-filter-segmented');
    fireEvent.click(within(filterSeg).getByText('Bug标签'));
    await waitFor(() => {
      expect(calls.some((c) => c.url === '/api/tasks/query' && c.method === 'POST' && JSON.stringify(c.body?.filter ?? {}).includes('"fieldId":"labelIds"'))).toBe(true);
    });

    // 打开 t-1 详情（深链或直接点卡片）
    const cardBtn = document.querySelector('[data-card-id="t-1"] button') as HTMLElement;
    fireEvent.click(cardBtn);
    await screen.findByTestId('task-labels-editor');
    await screen.findByTestId('core-fields-editor');

    // 勾选“紧急”标签并保存
    const labelBox = screen.getByTestId('task-labels-editor');
    fireEvent.click(within(labelBox).getByRole('checkbox', { name: '紧急' }));
    fireEvent.click(within(screen.getByTestId('save-task-labels')).getByRole('button'));
    await screen.findByText('标签已保存');
    const put = calls.find((c) => c.method === 'PUT' && c.url === '/api/v1/tasks/t-1/labels');
    expect((put?.body?.labelIds as string[]).sort()).toEqual(['lbl-bug', 'lbl-urgent'].sort());
    expect(typeof put?.body?.expectedVersion).toBe('number');

    // 详情快捷新建标签并立即附加
    fireEvent.change(screen.getByLabelText('详情新标签名称'), { target: { value: '线上问题' } });
    fireEvent.click(within(labelBox).getByRole('button', { name: '新建并添加标签' }));
    await screen.findByText('标签已添加');
    expect(calls.some((c) => c.method === 'POST' && c.url === '/api/v1/labels' && c.body?.name === '线上问题')).toBe(true);
    const lastPut = [...calls].reverse().find((c) => c.method === 'PUT' && c.url === '/api/v1/tasks/t-1/labels');
    expect((lastPut?.body?.labelIds as string[]).some((id) => id.startsWith('lbl-new-'))).toBe(true);

    // 修改优先级 -> 高，保存执行信息
    const coreBox = screen.getByTestId('core-fields-editor');
    fireEvent.click(within(coreBox).getByText('高'));
    fireEvent.click(within(screen.getByTestId('save-core-fields')).getByRole('button'));
    await screen.findByText('执行信息已保存');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url === '/api/v1/tasks/t-1');
    expect(patch?.body).toMatchObject({ patch: { priority: 'high' } });
  });

  it('任务视图标题与预设/标签筛选合并为顶部 header，其余内容放在 header 下方', async () => {
    const { fetcher } = makeLabelBoardFetcher();
    render(<><Toaster /><TaskBoardView fetcher={fetcher} /></>);

    await screen.findByTestId('label-filter-segmented');
    const root = screen.getByTestId('task-board-view');
    const header = screen.getByTestId('task-board-header');

    expect(header.tagName).toBe('HEADER');
    expect(header.classList.contains('app-sticky-head')).toBe(true);
    expect(header.parentElement).toBe(root);
    expect(within(header).getByRole('heading', { name: '任务视图' })).toBeTruthy();
    expect(within(header).getByTestId('open-create-task')).toBeTruthy();
    expect(header.querySelector('[data-testid="label-filter-segmented"]')).toBeNull();
    expect(header.textContent).not.toContain('过滤标签与导航');
    expect(header.textContent).not.toContain('当前视图进度');

    const filters = screen.getByTestId('task-board-filters');
    expect(filters.previousElementSibling).toBe(header);
    expect(within(filters).getByTestId('agent-view-tab')).toBeTruthy();
    expect(within(filters).getByTestId('label-filter-segmented')).toBeTruthy();
    expect(within(filters).getByRole('button', { name: '按标签汇总' })).toBeTruthy();

    const body = screen.getByTestId('task-board-body');
    expect(body.parentElement).toBe(root);
    expect(body.previousElementSibling).toBe(filters);
    expect(within(body).getByTestId('saved-query-nav-panel').classList.contains('tb-nav-sticky')).toBe(true);
    const statusBoard = document.querySelector('.ledger-status-board') as HTMLElement;
    expect(statusBoard).toBeTruthy();
    expect(statusBoard.querySelector('.pactor-agent-kanban__col-new-btn')).toBeNull();
    expect(statusBoard.querySelector('.pactor-agent-kanban__col-add')).toBeNull();
    expect(body.textContent).toContain('当前视图进度');
  });
});
