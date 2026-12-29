// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ProjectWorkbench } from '../src/frontend/components/ProjectWorkbench';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(cleanup);

interface MockTask {
  id: string;
  title: string;
  projectId: string;
  statusId: string;
  statusCategory: string;
  priority: string;
  assigneeId: string | null;
  startDate: string | null;
  dueDate: string | null;
  version: number;
}

function makeProjectFetcher() {
  const dayOffset = (offset: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const projects = [
    { id: 'proj-alpha', name: 'Alpha 发布', visibility: 'private', version: 1 },
    { id: 'proj-beta', name: 'Beta 运营', visibility: 'public', version: 1 },
  ];
  const members = [
    { id: 'u-1', name: '张三', kind: 'user', role: 'owner' },
    { id: 'u-2', name: '陈工', kind: 'user', role: 'member' },
    { id: 'b-1', name: '测试 Bot', kind: 'bot', role: 'member' },
  ];
  const tasks: MockTask[] = [
    { id: 't1', title: '项目计划', projectId: 'proj-alpha', statusId: 'todo', statusCategory: 'todo', priority: 'high', assigneeId: 'u-1', startDate: dayOffset(0), dueDate: dayOffset(2), version: 1 },
    { id: 't2', title: '发布执行', projectId: 'proj-alpha', statusId: 'active', statusCategory: 'active', priority: 'urgent', assigneeId: 'u-2', startDate: dayOffset(0), dueDate: dayOffset(4), version: 2 },
    { id: 't3', title: '文档验收', projectId: 'proj-alpha', statusId: 'review', statusCategory: 'review', priority: 'normal', assigneeId: 'u-1', startDate: dayOffset(-1), dueDate: dayOffset(0), version: 1 },
    { id: 't4', title: '测试数据', projectId: 'proj-alpha', statusId: 'todo', statusCategory: 'todo', priority: 'low', assigneeId: 'b-1', startDate: '2020-01-01', dueDate: '2020-01-01', version: 1 },
    { id: 't5', title: '回归执行', projectId: 'proj-alpha', statusId: 'active', statusCategory: 'active', priority: 'high', assigneeId: 'b-1', startDate: dayOffset(0), dueDate: dayOffset(5), version: 1 },
    { id: 't6', title: 'Beta 渠道任务', projectId: 'proj-beta', statusId: 'todo', statusCategory: 'todo', priority: 'normal', assigneeId: 'u-1', startDate: dayOffset(0), dueDate: dayOffset(3), version: 1 },
  ];
  const savedQueries: Array<Record<string, unknown>> = [];
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  let seq = 100;

  const fetcher = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body });

    const ok = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data }) as Response;

    if (method === 'GET' && url === '/api/v1/projects') return ok({ projects: projects.map((p) => ({ ...p })) });
    if (method === 'GET' && url === '/api/v1/members') return ok({ members });
    if (method === 'GET' && url.startsWith('/api/v1/milestones')) return ok({ milestones: [{ id: 'ms-1', name: 'Alpha M1', projectId: 'proj-alpha', dueDate: dayOffset(6) }] });
    if (method === 'GET' && url.startsWith('/api/v1/tasks')) {
      return ok({ rows: tasks.map((t) => ({ ...t })), rowCount: tasks.length });
    }
    if (method === 'POST' && url === '/api/v1/tasks') {
      const t: MockTask = {
        id: `new-${seq++}`,
        title: String(body?.title ?? ''),
        projectId: String(body?.projectId ?? 'proj-alpha'),
        statusId: 'todo',
        statusCategory: 'todo',
        priority: 'normal',
        assigneeId: null,
        startDate: null,
        dueDate: null,
        version: 1,
      };
      tasks.push(t);
      return ok({ task: { ...t } }, 201);
    }
    const taskMatch = url.match(/^\/api\/v1\/tasks\/([^/]+)$/);
    if (taskMatch && method === 'PATCH') {
      const t = tasks.find((x) => x.id === taskMatch[1])!;
      if (body?.title !== undefined) t.title = String(body.title);
      if (body?.assigneeId !== undefined) t.assigneeId = body.assigneeId as string | null;
      if (body?.dueDate !== undefined) t.dueDate = body.dueDate as string | null;
      if (body?.startDate !== undefined) t.startDate = body.startDate as string | null;
      t.version += 1;
      return ok({ task: { ...t } });
    }
    if (taskMatch && method === 'DELETE') {
      const idx = tasks.findIndex((x) => x.id === taskMatch[1]);
      if (idx >= 0) tasks.splice(idx, 1);
      return ok({ ok: true });
    }
    if (method === 'POST' && url === '/api/tasks/commands') {
      const t = tasks.find((x) => x.id === body?.itemId);
      if (!t) return ok({ error: 'not_found' }, 404);
      t.statusCategory = String(body?.targetColumnKey);
      t.statusId = t.statusCategory;
      t.version += 1;
      return ok({ ok: true, task: { ...t } });
    }
    if (method === 'GET' && url === '/api/v1/saved-queries') return ok({ savedQueries: savedQueries.map((s) => ({ ...s })) });
    if (method === 'POST' && url === '/api/v1/saved-queries') {
      const sq = { id: `sq-${savedQueries.length + 1}`, name: body?.name, filter: body?.filter, sort: body?.sort ?? [], share: body?.share ?? 'personal', health: { valid: true, issues: [] } };
      savedQueries.push(sq);
      return ok({ savedQuery: sq }, 201);
    }
    const sqMatch = url.match(/^\/api\/v1\/saved-queries\/([^/]+)$/);
    if (sqMatch && method === 'GET') {
      const sq = savedQueries.find((s) => s.id === sqMatch[1]);
      return sq ? ok({ savedQuery: sq }) : ok({ error: 'not_found' }, 404);
    }
    if (method === 'PATCH' && url.match(/^\/api\/v1\/projects\/[^/]+$/)) {
      const pid = url.split('/').pop();
      const p = projects.find((x) => x.id === pid)!;
      if (body?.name !== undefined) p.name = String(body.name);
      if (body?.visibility !== undefined) p.visibility = String(body.visibility);
      p.version += 1;
      return ok({ project: { ...p } });
    }
    if (method === 'POST' && url === '/api/v1/workspace/plan-preview') {
      return ok({
        reply: '已生成项目计划预览。',
        plan: {
          title: '项目推进计划',
          summary: '梳理 → 执行 → 验收',
          items: [{ title: '梳理里程碑范围', estimateDays: 2, dependsOn: null }],
        },
        scope: { projectId: body?.projectId ?? null, projectName: 'Alpha 发布' },
      });
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls, tasks, savedQueries };
}

describe('ProjectWorkbench（项目多视图工作台）', () => {
  it('按原型渲染三行顶栏/工具栏/底部摘要，默认泳道按人员与 Bot 分行', async () => {
    const mock = makeProjectFetcher();
    const { container } = render(<ProjectWorkbench fetcher={mock.fetcher} />);

    await waitFor(() => expect(container.querySelector('[data-testid="pv-swimlane"] .pactor-agent-kanban')).toBeTruthy());

    const topbar = screen.getByTestId('project-topbar');
    expect(within(topbar).getByText('项目')).toBeTruthy();
    expect(within(topbar).getByText('成员')).toBeTruthy();
    expect(within(topbar).getByText('进度')).toBeTruthy();
    expect(within(topbar).getByText('设置')).toBeTruthy();
    expect(within(topbar).getByText('AI 对话')).toBeTruthy();

    const switcher = screen.getByTestId('project-view-switcher');
    for (const label of ['概览', '列表', '泳道', '甘特', '日历']) {
      expect(within(switcher).getByRole('radio', { name: label })).toBeTruthy();
    }
    expect(within(switcher).queryByRole('radio', { name: '表格' })).toBeNull();
    expect(within(switcher).queryByRole('radio', { name: '看板' })).toBeNull();
    expect(within(switcher).queryByRole('radio', { name: '时间线' })).toBeNull();
    expect(within(switcher).getByRole('radio', { name: '泳道' }).getAttribute('aria-checked')).toBe('true');

    const toolbar = screen.getByTestId('project-toolbar');
    for (const name of ['+ 新建', '筛选', '分组', '布局', '保存视图']) {
      expect(within(toolbar).getByRole('button', { name })).toBeTruthy();
    }
    expect(within(toolbar).getByRole('button', { name: /^排序/ })).toBeTruthy();

    const swimlane = screen.getByTestId('pv-swimlane');
    expect(swimlane.textContent).toContain('人员');
    expect(swimlane.textContent).toContain('Bot');
    expect(swimlane.textContent).toContain('待执行');
    expect(swimlane.textContent).toContain('执行中');
    expect(swimlane.textContent).toContain('待审核');
    expect(swimlane.textContent).toContain('项目计划');
    expect(swimlane.textContent).toContain('回归执行');
    expect(swimlane.textContent).not.toContain('Beta 渠道任务');

    const summary = screen.getByTestId('project-summary-bar');
    for (const label of ['里程碑', '项目进度', '待审核', '阻塞', '逾期']) {
      expect(summary.textContent).toContain(label);
    }
    expect(summary.textContent).toContain('逾期 1');
  });

  it('五种展现形式全部切换成功且列表视图使用 DataTable（不含旧列表与表格）', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('项目计划'));

    fireEvent.click(screen.getByRole('radio', { name: '概览' }));
    expect(screen.getByTestId('pv-overview')).toBeTruthy();
    expect(screen.getByTestId('pv-overview').textContent).toContain('Alpha M1');

    fireEvent.click(screen.getByRole('radio', { name: '列表' }));
    expect(screen.getByTestId('pv-list').querySelector('.pactor-agent-table')).toBeTruthy();
    expect(screen.getByTestId('pv-list').textContent).toContain('项目计划');
    expect(screen.queryByTestId('pv-table')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: '甘特' }));
    await waitFor(() => expect(screen.getByTestId('pv-gantt').querySelector('[data-gantt-chart="true"]')).toBeTruthy());
    expect(screen.getByTestId('pv-gantt').textContent).toContain('项目计划');

    fireEvent.click(screen.getByRole('radio', { name: '日历' }));
    expect(screen.getByTestId('pv-calendar').querySelector('.pactor-agent-cal-board')).toBeTruthy();
    expect(screen.getByTestId('pv-calendar').textContent).toContain('文档验收');
  });

  it('列表视图（DataTable）行内编辑标题与截止日期并持久化；筛选与新建生效', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('项目计划'));

    fireEvent.click(screen.getByRole('radio', { name: '列表' }));
    await waitFor(() => expect(screen.getByRole('button', { name: '编辑 项目计划' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '编辑 项目计划' }));
    const editingRow = document.querySelector('tr[data-editing="true"]') as HTMLElement;
    fireEvent.change(editingRow.querySelector('input[aria-label="任务标题"]')!, { target: { value: '项目计划（评审稿）' } });
    fireEvent.change(editingRow.querySelector('input[aria-label="截止日期"]')!, { target: { value: '2027-01-15' } });
    fireEvent.click(within(editingRow).getByRole('button', { name: /^保存/ }));

    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH' && c.url.endsWith('/t1'))).toBe(true));
    const patch = mock.calls.find((c) => c.method === 'PATCH' && c.url.endsWith('/t1'))!;
    expect(patch.body).toMatchObject({ title: '项目计划（评审稿）', dueDate: '2027-01-15' });
    await waitFor(() => expect(screen.getAllByText(/项目计划（评审稿）/).length).toBeGreaterThan(0));

    fireEvent.click(within(screen.getByTestId('project-toolbar')).getByRole('button', { name: '筛选' }));
    fireEvent.click(screen.getByRole('radio', { name: '待审核' }));
    const visibleRowTexts = (el: HTMLElement) => Array.from(el.querySelectorAll('tbody tr[data-row]')).map((tr) => tr.textContent ?? '');
    await waitFor(() => {
      const texts = visibleRowTexts(screen.getByTestId('pv-list'));
      expect(texts).toHaveLength(1);
      expect(texts[0]).toContain('文档验收');
      expect(texts[0]).not.toContain('项目计划（评审稿）');
    });

    fireEvent.click(within(screen.getByTestId('project-toolbar')).getByRole('button', { name: '+ 新建' }));
    const quickInput = screen.getByLabelText('项目内快捷新建');
    fireEvent.change(quickInput, { target: { value: 'Alpha 冒烟任务' } });
    fireEvent.click(screen.getByRole('button', { name: '确认新建' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url === '/api/v1/tasks' && c.body?.title === 'Alpha 冒烟任务' && c.body?.projectId === 'proj-alpha')).toBe(true));
  });

  it('分组切换、保存并应用视图配置', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('项目计划'));

    fireEvent.click(within(screen.getByTestId('project-toolbar')).getByRole('button', { name: '筛选' }));
    fireEvent.click(screen.getByRole('radio', { name: '待审核' }));

    fireEvent.click(within(screen.getByTestId('project-toolbar')).getByRole('button', { name: '保存视图' }));
    fireEvent.change(screen.getByLabelText('视图名称'), { target: { value: 'Alpha 待审核视图' } });
    fireEvent.click(screen.getByRole('button', { name: '确认保存视图' }));

    await waitFor(() => expect(mock.savedQueries).toHaveLength(1));
    expect(mock.savedQueries[0]).toMatchObject({ name: 'Alpha 待审核视图' });

    fireEvent.click(screen.getByRole('radio', { name: '全部' }));
    fireEvent.click(screen.getByRole('radio', { name: '列表' }));
    expect(screen.getByTestId('pv-list').querySelector('.pactor-agent-table')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Alpha 待审核视图' }));
    await waitFor(() => {
      const rows = Array.from(screen.getByTestId('pv-list').querySelectorAll('tbody tr[data-row]')).map((tr) => tr.textContent ?? '');
      expect(rows).toHaveLength(1);
      expect(rows[0]).toContain('文档验收');
    });
  });

  it('顶部分区成员/进度/设置可用，AI 对话右侧面板绑定当前项目', async () => {
    const mock = makeProjectFetcher();
    const { container } = render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('项目计划'));

    const topbar = screen.getByTestId('project-topbar');
    fireEvent.click(within(topbar).getByRole('button', { name: '成员' }));
    expect(screen.getByTestId('pv-members').textContent).toContain('张三');
    expect(screen.getByTestId('pv-members').textContent).toContain('测试 Bot');

    fireEvent.click(within(topbar).getByRole('button', { name: '进度' }));
    expect(screen.getByTestId('pv-progress').textContent).toContain('Alpha M1');

    fireEvent.click(within(topbar).getByRole('button', { name: '设置' }));
    const nameInput = screen.getByLabelText('项目名称设置');
    fireEvent.change(nameInput, { target: { value: 'Alpha 发布二期' } });
    fireEvent.click(screen.getByRole('button', { name: '保存项目信息' }));
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'PATCH' && c.url === '/api/v1/projects/proj-alpha' && c.body?.name === 'Alpha 发布二期')).toBe(true));
    await waitFor(() => expect(within(topbar).getByText('Alpha 发布二期')).toBeTruthy());

    fireEvent.click(within(topbar).getByRole('button', { name: 'AI 对话' }));
    const aiPanel = screen.getByTestId('project-ai-panel');
    expect(aiPanel.querySelector('.pactor-chat-view')).toBeTruthy();
    expect(within(aiPanel).getByText('AI 对话 · Alpha 发布二期')).toBeTruthy();

    const composer = within(aiPanel).getByPlaceholderText(/输入消息/) as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: '梳理项目推进计划' } });
    fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter', charCode: 13, which: 13 });
    await waitFor(() => expect(aiPanel.textContent).toContain('梳理 → 执行 → 验收'), { timeout: 5000 });
    expect(mock.calls.find((c) => c.url === '/api/v1/workspace/plan-preview')?.body).toMatchObject({ projectId: 'proj-alpha' });

    fireEvent.click(within(topbar).getByRole('button', { name: 'AI 对话' }));
    expect(screen.queryByTestId('project-ai-panel')).toBeNull();
    expect(container.querySelector('[data-testid="pv-swimlane"]')).toBeNull();
  });
});
