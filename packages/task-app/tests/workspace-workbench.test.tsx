// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { WorkspaceWorkbench } from '../src/frontend/components/WorkspaceWorkbench';
import { resetChatSessionStorageForTests } from '../src/frontend/chat-session-store';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  resetChatSessionStorageForTests();
  toastManager.close();
});

interface MockTask {
  id: string;
  title: string;
  projectId: string;
  statusId: string;
  statusCategory: string;
  priority: string;
  assigneeId: string | null;
  version: number;
  updatedAt?: string;
  dueDate?: string | null;
}

async function chooseOption(trigger: HTMLElement, optionText: string) {
  fireEvent.click(trigger);
  await waitFor(() => {
    const opts = Array.from(document.querySelectorAll('[role="option"]'));
    expect(opts.some((o) => o.textContent?.trim() === optionText)).toBe(true);
  });
  const opt = Array.from(document.querySelectorAll('[role="option"]')).find(
    (o) => o.textContent?.trim() === optionText,
  ) as HTMLElement;
  fireEvent.pointerDown(opt, { button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(opt, { button: 0, pointerType: 'mouse' });
  fireEvent.click(opt, { button: 0 });
}

function tableRowIds(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('tbody tr[data-row]')).map((tr) => tr.getAttribute('data-row')!);
}

function visibleTaskTitles(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('tbody tr[data-row]')).map((tr) => tr.textContent ?? '');
}

function findRow(container: HTMLElement, text: string): HTMLElement {
  const row = Array.from(container.querySelectorAll('tbody tr[data-row]')).find((tr) =>
    (tr.textContent ?? '').includes(text),
  );
  if (!row) throw new Error(`Row not found for text: ${text}`);
  return row as HTMLElement;
}

function makeWorkspaceFetcher(extraActiveTasks = 0) {
  const projects = [
    { id: 'proj-default', name: '默认工作区项目' },
    { id: 'proj-alpha', name: 'Alpha 发布' },
    { id: 'proj-beta', name: 'Beta 运营' },
  ];
  const members = [
    { id: 'u-1', name: '演示管理员' },
    { id: 'u-2', name: '测试 Bot' },
    { id: 'u-3', name: '陈工' },
  ];
  const tasks: MockTask[] = [
    { id: 't-a1', title: '测试报告', projectId: 'proj-alpha', statusId: 'active', statusCategory: 'active', priority: 'normal', assigneeId: 'u-2', version: 1 },
    { id: 't-a2', title: '版本发布', projectId: 'proj-alpha', statusId: 'review', statusCategory: 'review', priority: 'high', assigneeId: 'u-3', version: 2 },
    { id: 't-a3', title: '文档整理', projectId: 'proj-alpha', statusId: 'blocked', statusCategory: 'blocked', priority: 'normal', assigneeId: null, version: 1 },
    { id: 't-b1', title: 'Beta 渠道调研', projectId: 'proj-beta', statusId: 'todo', statusCategory: 'todo', priority: 'low', assigneeId: 'u-1', version: 1 },
  ];
  for (let i = 1; i <= extraActiveTasks; i++) {
    tasks.push({
      id: `t-p${i}`,
      title: `分页补充任务 ${String(i).padStart(2, '0')}`,
      projectId: 'proj-default',
      statusId: 'active',
      statusCategory: 'active',
      priority: 'normal',
      assigneeId: 'u-1',
      version: 1,
    });
  }
  let seq = 100;
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];

  const fetcher = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (method === 'GET' && url === '/api/v1/projects') {
      return { ok: true, status: 200, json: async () => ({ projects }) } as Response;
    }
    if (method === 'GET' && url === '/api/v1/members') {
      return { ok: true, status: 200, json: async () => ({ members }) } as Response;
    }
    const projMatch = url.match(/^\/api\/v1\/projects\/([^/]+)$/);
    if (projMatch && method === 'GET') {
      const p = projects.find((x) => x.id === projMatch[1]);
      return { ok: Boolean(p), status: p ? 200 : 404, json: async () => ({ project: p ? { ...p, ownerId: 'u-1', visibility: 'private', status: 'active', version: 1 } : undefined }) } as Response;
    }
    const projMembersMatch = url.match(/^\/api\/v1\/projects\/([^/]+)\/members$/);
    if (projMembersMatch && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ members: members.map((m) => ({ ...m, kind: 'user', role: 'admin' })) }) } as Response;
    }
    if (method === 'GET' && url === '/api/v1/milestones') {
      return { ok: true, status: 200, json: async () => ({ milestones: [{ id: 'ms-1', name: 'Alpha M1' }] }) } as Response;
    }
    if (method === 'GET' && url.startsWith('/api/v1/tasks')) {
      return { ok: true, status: 200, json: async () => ({ rows: tasks.map((t) => ({ ...t })), rowCount: tasks.length }) } as Response;
    }
    if (method === 'POST' && url === '/api/v1/tasks') {
      const t: MockTask = {
        id: `new-${seq++}`, title: String(body?.title ?? ''), projectId: String(body?.projectId ?? 'proj-default'),
        statusId: 'todo', statusCategory: 'todo', priority: 'normal', assigneeId: null, version: 1,
      };
      tasks.push(t);
      return { ok: true, status: 201, json: async () => ({ task: { ...t } }) } as Response;
    }
    const patchMatch = url.match(/^\/api\/v1\/tasks\/([^/]+)$/);
    if (patchMatch && method === 'PATCH') {
      const t = tasks.find((x) => x.id === patchMatch[1])!;
      if (body?.title !== undefined) t.title = String(body.title);
      if (body?.assigneeId !== undefined) t.assigneeId = body.assigneeId as string | null;
      t.version += 1;
      return { ok: true, status: 200, json: async () => ({ task: { ...t } }) } as Response;
    }
    if (patchMatch && method === 'DELETE') {
      const idx = tasks.findIndex((x) => x.id === patchMatch[1]);
      if (idx >= 0) tasks.splice(idx, 1);
      return { ok: true, status: 200, json: async () => ({ ok: true }) } as Response;
    }
    if (method === 'POST' && url === '/api/tasks/commands') {
      const t = tasks.find((x) => x.id === body?.itemId)!;
      if (body?.targetColumnKey === 'done') {
        return { ok: false, status: 422, json: async () => ({ error: 'guard_rejected', reason: 'review_required' }) } as Response;
      }
      t.statusCategory = String(body?.targetColumnKey);
      t.statusId = t.statusCategory;
      t.version += 1;
      return { ok: true, status: 200, json: async () => ({ ok: true, task: { ...t } }) } as Response;
    }
    if (method === 'POST' && url === '/api/v1/workspace/plan-preview') {
      return {
        ok: true, status: 200,
        json: async () => ({
          reply: '已生成 3 项计划预览，确认后才写入任务，不会覆盖中间工作区。',
          plan: {
            title: '任务计划预览',
            summary: '需求 → 开发 → 测试',
            items: [
              { title: '需求范围与发布目标确认', estimateDays: 2, dependsOn: null },
              { title: '开发联调与构建验证', estimateDays: 3, dependsOn: 0 },
              { title: '测试验收与发布上线', estimateDays: 2, dependsOn: 1 },
            ],
          },
          scope: { projectId: body?.projectId ?? null, projectName: 'Alpha 发布', defaultProjectId: body?.projectId ?? 'proj-default' },
          actorId: 'u-1',
        }),
      } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls, tasks };
}

describe('WorkspaceWorkbench（DataTable 任务列表 + 无侧栏 + Pactor 控件）', () => {
  it('使用 Pactor Pro DataTable 渲染任务列表，无 workspace-sidenav，切换项目范围并快捷新建继承当前项目', async () => {
    const mock = makeWorkspaceFetcher();
    const { container } = render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);

    await waitFor(() => expect(container.querySelectorAll('tbody tr[data-row]').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('workspace-sidenav')).toBeNull();
    const table = container.querySelector('table.pactor-agent-table__grid');
    expect(table).toBeTruthy();

    const main = screen.getByTestId('workspace-main');
    expect(screen.queryByRole('radio', { name: '今日工作' })).toBeNull();
    expect(screen.queryByRole('radio', { name: '我的任务' })).toBeNull();
    expect(screen.queryByRole('radio', { name: '待审核' })).toBeNull();
    expect(within(main).getByTestId('workspace-task-table')).toBeTruthy();
    expect(main.querySelector('[data-slot="card"] .pactor-agent-table')).toBeNull();
    expect(document.querySelector('[data-testid="workspace-workbench"] .ledger-page-title')).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId('workspace-project-list').classList.contains('pulse-grid')).toBe(true));
    expect(screen.getByPlaceholderText('搜索 / 快捷命令')).toBeTruthy();
    expect(screen.queryByText('AI 对话 · 当前空间')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'AI 对话' }));
    expect(screen.getByText('AI 对话 · 当前空间')).toBeTruthy();
    expect(screen.getByText('项目进度 / 风险摘要')).toBeTruthy();
    expect(visibleTaskTitles(container).some((t) => t.includes('Beta 渠道调研'))).toBe(true);

    await chooseOption(screen.getByLabelText('项目范围'), 'Alpha 发布');
    await waitFor(() => expect(visibleTaskTitles(container).some((t) => t.includes('Beta 渠道调研'))).toBe(false));
    expect(screen.getByText('AI 对话 · Alpha 发布')).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('top-quick-new')).getByRole('button'));
    const createDialog = await screen.findByTestId('workspace-create-dialog');
    expect(createDialog.getAttribute('data-slot')).toBe('dialog-content');
    fireEvent.change(within(createDialog).getByLabelText('快捷新建任务标题'), { target: { value: '冒烟脚本检查' } });
    fireEvent.click(within(createDialog).getByRole('button', { name: '创建任务' }));
    await waitFor(() => expect(screen.queryByTestId('workspace-create-dialog')).toBeNull());

    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url === '/api/v1/tasks')).toBe(true));
    const createCall = mock.calls.find((c) => c.method === 'POST' && c.url === '/api/v1/tasks')!;
    expect(createCall.body).toMatchObject({ title: '冒烟脚本检查', projectId: 'proj-alpha' });
    await waitFor(() => expect(visibleTaskTitles(container).some((t) => t.includes('冒烟脚本检查'))).toBe(true));
    expect(visibleTaskTitles(container).some((t) => t.includes('Beta 渠道调研'))).toBe(false);
  });

  it('DataTable 行内编辑标题/负责人/状态并写回接口；状态守卫拒绝时提示并回滚显示', async () => {
    const mock = makeWorkspaceFetcher();
    const { container } = render(<><Toaster /><WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" /></>);
    await waitFor(() => expect(screen.getByRole('button', { name: '编辑 测试报告' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '编辑 测试报告' }));
    const editingRow = container.querySelector('tr[data-editing="true"]') as HTMLElement;
    expect(editingRow).toBeTruthy();
    const titleInput = editingRow.querySelector('input[aria-label="任务标题"]') as HTMLInputElement;
    const ownerInput = editingRow.querySelector('input[aria-label="负责人"]') as HTMLInputElement;
    const statusInput = Array.from(editingRow.querySelectorAll('input')).find((i) => (i.getAttribute('aria-label') ?? '').startsWith('状态'))!;
    fireEvent.change(titleInput, { target: { value: '测试报告（已修订）' } });
    fireEvent.change(ownerInput, { target: { value: '陈工' } });
    fireEvent.change(statusInput, { target: { value: '待处理' } });
    fireEvent.click(within(editingRow).getByRole('button', { name: /^保存/ }));

    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/t-a1'))).toBe(true));
    const patchCall = mock.calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/t-a1'))!;
    expect(patchCall.body).toMatchObject({ expectedVersion: 1, title: '测试报告（已修订）', assigneeId: 'u-3' });
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url === '/api/tasks/commands' && c.body?.targetColumnKey === 'todo')).toBe(true));
    await waitFor(() => expect(findRow(container, '测试报告（已修订）').textContent).toContain('待处理'));

    // 触发守卫拒绝（422 review_required）
    fireEvent.click(screen.getByRole('button', { name: '编辑 测试报告（已修订）' }));
    const editingRow2 = container.querySelector('tr[data-editing="true"]') as HTMLElement;
    const statusInput2 = Array.from(editingRow2.querySelectorAll('input')).find((i) => (i.getAttribute('aria-label') ?? '').startsWith('状态'))!;
    fireEvent.change(statusInput2, { target: { value: '已完成' } });
    fireEvent.click(within(editingRow2).getByRole('button', { name: /^保存/ }));

    await waitFor(() => {
      const errorToasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="error"]'));
      expect(errorToasts.some((el) => el.textContent?.includes('review_required'))).toBe(true);
    });
    expect(container.querySelector('[data-slot="message"]')).toBeTruthy();
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await waitFor(() => expect(findRow(container, '测试报告（已修订）').textContent).toContain('待处理'));
    expect(findRow(container, '测试报告（已修订）').textContent).not.toContain('已完成');
  });

  it('DataTable 添加行与删除行同步到后端', async () => {
    const mock = makeWorkspaceFetcher();
    const { container } = render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);
    await waitFor(() => expect(screen.getByRole('button', { name: '添加行' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '添加行' }));
    const addRow = container.querySelector('tr[data-editing="true"]') as HTMLElement;
    fireEvent.change(addRow.querySelector('input[aria-label="任务标题"]')!, { target: { value: '表格新增任务' } });
    fireEvent.click(screen.getByRole('button', { name: '保存新行' }));

    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url === '/api/v1/tasks' && c.body?.title === '表格新增任务')).toBe(true));
    await waitFor(() => expect(visibleTaskTitles(container).some((t) => t.includes('表格新增任务'))).toBe(true));

    fireEvent.click(screen.getByRole('button', { name: '删除 文档整理' }));
    const pcTitle = document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement;
    expect(pcTitle?.textContent).toContain('文档整理');
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false);
    const popBox = pcTitle.closest('[data-slot="popover-content"]') as HTMLElement;
    fireEvent.click(within(popBox).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.includes('t-a3'))).toBe(true));
    await waitFor(() => expect(visibleTaskTitles(container).some((t) => t.includes('文档整理'))).toBe(false));
  });

  it('右侧使用 Pactor Chat 组件，AI 对话绑定当前范围、输出不覆盖主工作区、编辑预览后确认追加到当前项目', async () => {
    const mock = makeWorkspaceFetcher();
    const { container } = render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);
    await waitFor(() => expect(findRow(container, '测试报告')).toBeTruthy());

    await chooseOption(screen.getByLabelText('项目范围'), 'Alpha 发布');
    await waitFor(() => expect(visibleTaskTitles(container).some((t) => t.includes('Beta 渠道调研'))).toBe(false));

    const beforeRows = tableRowIds(container).sort();
    expect(beforeRows).toHaveLength(3);

    expect(screen.queryByTestId('workspace-ai-chat')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'AI 对话' }));
    const chatBox = screen.getByTestId('workspace-ai-chat');
    expect(chatBox.querySelector('.pactor-chat-view')).toBeTruthy();
    expect(within(chatBox).getByText('AI 对话 · Alpha 发布')).toBeTruthy();

    const composer = within(chatBox).getByPlaceholderText(/输入消息/) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: '创建发布计划' } });
    fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter', charCode: 13, which: 13 });

    await waitFor(() => expect(within(chatBox).getByText('需求 → 开发 → 测试')).toBeTruthy(), { timeout: 5000 });
    expect(mock.calls.find((c) => c.url === '/api/v1/workspace/plan-preview')?.body).toMatchObject({ message: '创建发布计划', projectId: 'proj-alpha' });
    expect(within(chatBox.querySelector('.plan-chat-scroll-area') as HTMLElement).getByText('创建发布计划')).toBeTruthy();

    expect(tableRowIds(container).sort()).toEqual(beforeRows);

    fireEvent.click(within(chatBox).getByRole('button', { name: '编辑' }));
    fireEvent.change(within(chatBox).getByLabelText('预览标题-0'), { target: { value: '定制发布范围确认' } });
    fireEvent.click(within(chatBox).getByRole('button', { name: '确认' }));

    await waitFor(() => expect(within(chatBox).getByText('已创建')).toBeTruthy());
    const createCalls = mock.calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/tasks');
    expect(createCalls).toHaveLength(3);
    expect(createCalls[0]?.body).toMatchObject({ title: '定制发布范围确认', projectId: 'proj-alpha' });
    expect(createCalls.every((c) => c.body?.projectId === 'proj-alpha')).toBe(true);

    await waitFor(() => expect(container.querySelectorAll('tbody tr[data-row]').length).toBeGreaterThanOrEqual(6));
    expect(within(chatBox).getByText('定制发布范围确认')).toBeTruthy();
  });

  it('全部工作空间范围生成的计划卡标明实际默认项目，确认后写入该项目', async () => {
    const mock = makeWorkspaceFetcher();
    render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);
    expect(screen.queryByText('AI 对话 · 当前空间')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'AI 对话' }));
    await waitFor(() => expect(screen.getByText('AI 对话 · 当前空间')).toBeTruthy());

    const chatBox = screen.getByTestId('workspace-ai-chat');
    const composer = within(chatBox).getByPlaceholderText(/输入消息/) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: '整理发布计划' } });
    fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter', charCode: 13, which: 13 });

    await within(chatBox).findByTestId('workspace-plan-preview', undefined, { timeout: 5000 });
    expect(within(chatBox).getByText('创建到项目：默认工作区项目')).toBeTruthy();

    fireEvent.click(within(chatBox).getByRole('button', { name: '确认' }));
    await waitFor(() => expect(within(chatBox).getByText('已创建')).toBeTruthy());
    const createCalls = mock.calls.filter((c) => c.method === 'POST' && c.url === '/api/v1/tasks');
    expect(createCalls).toHaveLength(3);
    expect(createCalls.every((c) => c.body?.projectId === 'proj-default')).toBe(true);
  });

  it('顶部紧凑单行工具栏与概览指标联动任务页签，项目概览区整行填充', async () => {
    const mock = makeWorkspaceFetcher();
    const { container } = render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);
    await waitFor(() => expect(screen.getByTestId('metric-today').textContent).toContain('4'));

    const topActions = screen.getByTestId('workspace-top-actions');
    expect(within(topActions).getByPlaceholderText('搜索 / 快捷命令')).toBeTruthy();
    expect(within(topActions).getByRole('button', { name: '新建任务' })).toBeTruthy();
    for (const name of ['消息中心', '成员', '保存视图', '设置', '用户设置']) {
      expect(within(topActions).getByRole('button', { name })).toBeTruthy();
    }
    expect(topActions.lastElementChild?.textContent).toContain('AI 对话');

    const overview = screen.getByTestId('workspace-overview-stats');
    expect(within(overview).getByTestId('metric-mine').textContent).toContain('1');
    expect(within(overview).getByTestId('metric-review').textContent).toContain('1');
    expect(within(overview).getByTestId('metric-blocked').textContent).toContain('1');

    fireEvent.click(within(overview).getByTestId('metric-review'));
    expect(screen.getByTestId('metric-review').classList.contains('is-active')).toBe(true);
    await waitFor(() => {
      const titles = visibleTaskTitles(container);
      expect(titles.some((t) => t.includes('版本发布'))).toBe(true);
      expect(titles.some((t) => t.includes('测试报告'))).toBe(false);
    });

    fireEvent.click(within(overview).getByTestId('metric-blocked'));
    expect(screen.getByTestId('metric-blocked').classList.contains('is-active')).toBe(true);
    expect(screen.getByTestId('metric-today').classList.contains('is-active')).toBe(false);
    await waitFor(() => {
      const titles = visibleTaskTitles(container);
      expect(titles.some((t) => t.includes('文档整理'))).toBe(true);
      expect(titles.some((t) => t.includes('测试报告'))).toBe(false);
      expect(titles.some((t) => t.includes('版本发布'))).toBe(false);
      expect(titles.some((t) => t.includes('Beta 渠道调研'))).toBe(false);
    });
    fireEvent.click(within(overview).getByTestId('metric-today'));
    await waitFor(() => expect(container.querySelectorAll('tbody tr[data-row]')).toHaveLength(4));

    expect(screen.getByTestId('workspace-project-list').classList.contains('ws-project-grid')).toBe(true);
    expect(container.querySelector('.ws-task-toolbar')).toBeNull();
    expect(screen.queryByLabelText('今日工作任务面板')).toBeNull();

    const initialProjectList = screen.getByTestId('workspace-project-list');
    expect(initialProjectList.querySelectorAll('.pulse-card')).toHaveLength(3);
    await chooseOption(screen.getByLabelText('项目范围'), 'Alpha 发布');
    await waitFor(() => {
      const cards = screen.getByTestId('workspace-project-list').querySelectorAll('.pulse-card');
      expect(cards).toHaveLength(1);
      expect(within(screen.getByTestId('workspace-project-list')).getByRole('button', { name: 'Alpha 发布' })).toBeTruthy();
      expect(within(screen.getByTestId('workspace-project-list')).queryByRole('button', { name: '默认工作区项目' })).toBeNull();
    });
    await chooseOption(screen.getByLabelText('项目范围'), '全部工作空间');
    await waitFor(() => expect(screen.getByTestId('workspace-project-list').querySelectorAll('.pulse-card')).toHaveLength(3));

    const leftCol = container.querySelector('.ws-left-col') as HTMLElement;
    expect(screen.queryByTestId('workspace-ai-chat')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'AI 对话' }));
    const chatPanel = screen.getByTestId('workspace-ai-chat');
    expect(leftCol).toBeTruthy();
    expect(chatPanel.classList.contains('ws-ai-sticky')).toBe(true);
    expect(chatPanel.parentElement?.classList.contains('ws-body-grid')).toBe(true);
    expect(leftCol.contains(chatPanel)).toBe(false);
    expect(leftCol.contains(screen.getByTestId('workspace-overview-stats'))).toBe(true);
    expect(leftCol.contains(screen.getByTestId('workspace-main'))).toBe(true);

    fireEvent.click(within(chatPanel).getByRole('button', { name: '关闭对话' }));
    expect(screen.queryByTestId('workspace-ai-chat')).toBeNull();
  });

  it('快捷新建成功提示使用 Message 组件与 success toast，不渲染内联成功状态条', async () => {
    const mock = makeWorkspaceFetcher();
    const { container } = render(<><Toaster /><WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" /></>);
    await waitFor(() => expect(container.querySelectorAll('tbody tr[data-row]').length).toBeGreaterThan(0));

    fireEvent.click(within(screen.getByTestId('top-quick-new')).getByRole('button'));
    const dialog = await screen.findByTestId('workspace-create-dialog');
    fireEvent.change(within(dialog).getByLabelText('快捷新建任务标题'), { target: { value: 'Message 成功提示任务' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '创建任务' }));

    await waitFor(() => {
      const toasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="success"]'));
      expect(toasts.some((t) => t.textContent?.includes('Message 成功提示任务'))).toBe(true);
    });
    await waitFor(() => expect(screen.queryByTestId('workspace-create-dialog')).toBeNull());
    expect(container.querySelector('[data-testid="workspace-workbench"] > [role="status"]')).toBeNull();
  });

  it('任务列表分页展示且默认每页 20 条，支持页码与上一页/下一页切换', async () => {
    const mock = makeWorkspaceFetcher(41);
    const { container } = render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);
    await waitFor(() => expect(container.querySelectorAll('tbody tr[data-row]').length).toBe(20));

    const pageSizeSelect = screen.getByLabelText('每页行数') as HTMLSelectElement;
    expect(pageSizeSelect.value).toBe('20');
    const firstPageIds = tableRowIds(container);
    expect(firstPageIds).toHaveLength(20);

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => expect(tableRowIds(container)).not.toEqual(firstPageIds));
    expect(tableRowIds(container)).toHaveLength(20);
    expect(container.querySelector('.pactor-agent-table__pager [aria-current="page"]')?.textContent).toBe('2');

    fireEvent.click(screen.getByRole('button', { name: '下一页' }));
    await waitFor(() => expect(tableRowIds(container)).toHaveLength(5));
    expect(container.querySelector('.pactor-agent-table__pager [aria-current="page"]')?.textContent).toBe('3');
    expect((screen.getByRole('button', { name: '下一页' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: '上一页' }));
    await waitFor(() => expect(tableRowIds(container)).toHaveLength(20));

    fireEvent.click(container.querySelector('.pactor-agent-table__pager button[aria-label*="1"]') as HTMLElement);
    await waitFor(() => expect(tableRowIds(container)).toEqual(firstPageIds));
  });

  it('概览与项目列表布局分离：概览为通栏横向条，不随项目数量拉伸', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(process.cwd(), 'packages/task-app/src/frontend/components/task-app.css'), 'utf8');
    const bandRule = css.match(/\.ws-overview-band\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(bandRule).toContain('grid-template-columns: minmax(0, 1fr)');
    expect(bandRule).toContain('align-items: start');
    const summaryRule = css.match(/\.ws-summary-card\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(summaryRule).toContain('flex-direction: row');

    render(<WorkspaceWorkbench fetcher={makeWorkspaceFetcher().fetcher} currentUserId="u-1" />);
    const overview = await screen.findByTestId('workspace-overview-stats');
    const projectList = screen.getByTestId('workspace-project-list');
    expect(overview.parentElement).toBe(projectList.parentElement);
    expect(overview.parentElement?.classList.contains('ws-overview-band')).toBe(true);
  });

  it('仅一个项目且 AI 对话未打开时范围概览与项目同行展示，打开 AI 或切回多项目时恢复纵向', async () => {
    render(<WorkspaceWorkbench fetcher={makeWorkspaceFetcher().fetcher} currentUserId="u-1" />);
    const bandSelector = () => document.querySelector('.ws-overview-band') as HTMLElement;
    await screen.findByTestId('workspace-overview-stats');
    expect(bandSelector().classList.contains('ws-overview-band--inline')).toBe(false);

    await chooseOption(screen.getByLabelText('项目范围'), 'Alpha 发布');
    await waitFor(() => expect(bandSelector().classList.contains('ws-overview-band--inline')).toBe(true));
    const overview = screen.getByTestId('workspace-overview-stats');
    const projectList = screen.getByTestId('workspace-project-list');
    expect(overview.parentElement).toBe(projectList.parentElement);
    expect(projectList.querySelectorAll('.pulse-card')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'AI 对话' }));
    expect(bandSelector().classList.contains('ws-overview-band--inline')).toBe(false);

    fireEvent.click(within(screen.getByTestId('workspace-ai-chat')).getByRole('button', { name: '关闭对话' }));
    expect(bandSelector().classList.contains('ws-overview-band--inline')).toBe(true);

    await chooseOption(screen.getByLabelText('项目范围'), '全部工作空间');
    await waitFor(() => expect(bandSelector().classList.contains('ws-overview-band--inline')).toBe(false));
  });

  it('项目进度摘要中所有项目名可点击查看项目详情', async () => {
    const mock = makeWorkspaceFetcher();
    render(<WorkspaceWorkbench fetcher={mock.fetcher} currentUserId="u-1" />);
    const projectList = await screen.findByTestId('workspace-project-list');
    await waitFor(() => expect(within(projectList).getByRole('button', { name: 'Beta 运营' })).toBeTruthy());
    expect(within(projectList).getByRole('button', { name: '默认工作区项目' })).toBeTruthy();
    expect(within(projectList).getByRole('button', { name: 'Alpha 发布' })).toBeTruthy();

    fireEvent.click(within(projectList).getByRole('button', { name: 'Beta 运营' }));
    const dialog = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog).getByText('Beta 运营')).toBeTruthy());
    expect(screen.getByTestId('project-detail-stats').textContent).toContain('任务总数');
    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());
  });
});
