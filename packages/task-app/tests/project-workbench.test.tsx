// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ProjectWorkbench } from '../src/frontend/components/ProjectWorkbench';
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
  window.history.replaceState({}, '', '/');
});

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
  labelIds?: string[];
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
    { id: 't1', title: '项目计划', projectId: 'proj-alpha', statusId: 'todo', statusCategory: 'todo', priority: 'high', assigneeId: 'u-1', startDate: dayOffset(0), dueDate: dayOffset(2), version: 1, labelIds: ['lbl-fe'] },
    { id: 't2', title: '发布执行', projectId: 'proj-alpha', statusId: 'active', statusCategory: 'active', priority: 'urgent', assigneeId: 'u-2', startDate: dayOffset(0), dueDate: dayOffset(4), version: 2, labelIds: ['lbl-fe'] },
    { id: 't3', title: '文档验收', projectId: 'proj-alpha', statusId: 'review', statusCategory: 'review', priority: 'normal', assigneeId: 'u-1', startDate: dayOffset(-1), dueDate: dayOffset(0), version: 1, labelIds: ['lbl-bug'] },
    { id: 't4', title: '测试数据', projectId: 'proj-alpha', statusId: 'todo', statusCategory: 'todo', priority: 'low', assigneeId: 'b-1', startDate: '2020-01-01', dueDate: '2020-01-01', version: 1, labelIds: [] },
    { id: 't5', title: '回归执行', projectId: 'proj-alpha', statusId: 'active', statusCategory: 'active', priority: 'high', assigneeId: 'b-1', startDate: dayOffset(0), dueDate: dayOffset(5), version: 1, labelIds: ['lbl-bug', 'lbl-gray'] },
    { id: 't6', title: 'Beta 渠道任务', projectId: 'proj-beta', statusId: 'active', statusCategory: 'active', priority: 'normal', assigneeId: 'u-1', startDate: dayOffset(0), dueDate: dayOffset(3), version: 1, labelIds: [] },
  ];
  const labels = [
    { id: 'lbl-fe', name: '前端体验', colorToken: 'sky', lifecycle: 'active' },
    { id: 'lbl-bug', name: '缺陷修复', colorToken: 'rose', lifecycle: 'active' },
    { id: 'lbl-gray', name: '日常杂务', colorToken: 'gray', lifecycle: 'active' },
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
    const projMembersMatch = url.match(/^\/api\/v1\/projects\/([^/]+)\/members$/);
    if (projMembersMatch && method === 'GET') return ok({ members: members.map((m) => ({ ...m, role: 'admin' })) });
    const projGetMatch = url.match(/^\/api\/v1\/projects\/([^/]+)$/);
    if (projGetMatch && method === 'GET') {
      const p = projects.find((x) => x.id === projGetMatch[1]);
      return p ? ok({ project: { ...p, ownerId: 'u-1', status: 'active', createdAt: '2026-12-01T00:00:00.000Z' } }) : ok({ error: 'not_found' }, 404);
    }
    if (method === 'GET' && url.startsWith('/api/v1/milestones')) return ok({ milestones: [{ id: 'ms-1', name: 'Alpha M1', projectId: 'proj-alpha', dueDate: dayOffset(6) }] });
    if (method === 'GET' && url.startsWith('/api/v1/labels')) return ok({ labels });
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
  it('按原型渲染三行顶栏/工具栏/底部摘要，默认看板按状态平铺并提供状态/负责人切换', async () => {
    const mock = makeProjectFetcher();
    const { container } = render(<ProjectWorkbench fetcher={mock.fetcher} />);

    await waitFor(() => expect(container.querySelector('[data-testid="pv-swimlane"] .pactor-agent-kanban')).toBeTruthy());

    const topbar = screen.getByTestId('project-topbar');
    expect(topbar.classList.contains('ledger-page-head')).toBe(true);
    expect(topbar.classList.contains('app-sticky-head')).toBe(true);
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
    for (const name of ['新建', '筛选', '布局', '保存视图']) {
      expect(within(toolbar).getByRole('button', { name })).toBeTruthy();
    }
    expect(within(toolbar).queryByRole('button', { name: '分组' })).toBeNull();
    expect(within(toolbar).getByRole('button', { name: /^排序/ })).toBeTruthy();

    const swimlane = screen.getByTestId('pv-swimlane');
    expect(swimlane.classList.contains('ledger-swimlane')).toBe(true);

    const groupToggle = swimlane.querySelector('.pactor-agent-kanban__group-toggle') as HTMLElement;
    expect(groupToggle).toBeTruthy();
    const statusToggleBtn = within(groupToggle).getByRole('button', { name: '状态' });
    const assigneeToggleBtn = within(groupToggle).getByRole('button', { name: '负责人' });
    expect(statusToggleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(assigneeToggleBtn.getAttribute('aria-pressed')).toBe('false');

    for (const label of ['优先级', '标签', '负责人']) {
      expect(swimlane.querySelector(`.pactor-agent-kanban__filter-btn[aria-label="${label}"]`)).toBeTruthy();
    }
    expect(screen.getByRole('textbox', { name: '按标题或编号筛选任务' })).toBeTruthy();

    const kanbanEl = swimlane.querySelector('.pactor-agent-kanban') as HTMLElement;
    expect(kanbanEl.getAttribute('data-group-by')).toBe('status');
    expect(swimlane.querySelector('.pactor-agent-kanban__board')).toBeTruthy();
    const flatHeads = Array.from(swimlane.querySelectorAll('.pactor-agent-kanban__board .pactor-agent-kanban__col-name')).map(
      (el) => el.textContent?.trim(),
    );
    expect(flatHeads).toEqual(['执行中', '待审核', '阻塞', '已完成']);
    expect(swimlane.querySelector('[data-card-id="t1"]')).toBeNull();
    const t2Card = swimlane.querySelector('[data-card-id="t2"]') as HTMLElement;
    expect(t2Card).toBeTruthy();
    expect(t2Card.querySelector('.pactor-agent-kanban__card-prio')?.getAttribute('data-priority')).toBe('urgent');
    expect(t2Card.querySelector('.pactor-agent-kanban__card-avatar')).toBeTruthy();
    const badges = Array.from(t2Card.querySelectorAll('.pactor-agent-kanban__label-badge')).map((el) => el.textContent?.trim());
    expect(badges).toEqual(['前端体验']);
    expect((t2Card.querySelector('.pactor-agent-kanban__label-badge') as HTMLElement).style.getPropertyValue('--pactor-agent-kanban-tone')).toBe('var(--pactor-agent-kanban-tone-sky)');

    const t5Badges = Array.from(swimlane.querySelectorAll('[data-card-id="t5"] .pactor-agent-kanban__label-badge')) as HTMLElement[];
    expect(t5Badges.map((el) => el.textContent?.trim())).toEqual(['缺陷修复', '日常杂务']);
    expect(t5Badges[0]!.style.getPropertyValue('--pactor-agent-kanban-tone')).toBe('var(--pactor-agent-kanban-tone-rose)');
    expect(t5Badges[1]!.style.getPropertyValue('--pactor-agent-kanban-tone')).toBe('var(--pactor-agent-kanban-tone-teal)');
    expect(swimlane.textContent).toContain('执行中');
    expect(swimlane.textContent).toContain('待审核');
    expect(swimlane.textContent).toContain('发布执行');
    expect(swimlane.textContent).toContain('回归执行');
    expect(swimlane.textContent).not.toContain('Beta 渠道任务');

    const summary = screen.getByTestId('project-summary-bar');
    for (const label of ['里程碑', '项目进度', '待审核', '阻塞', '逾期']) {
      expect(summary.textContent).toContain(label);
    }
    expect(summary.textContent).toContain('逾期 1');
  });

  it('看板切换为「负责人」后按成员分泳道展示，跨泳道移动同步负责人且不重复发状态命令', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await screen.findByTestId('pv-swimlane');

    const toggleBtn = (name: string) => {
      const toggle = screen.getByTestId('pv-swimlane').querySelector('.pactor-agent-kanban__group-toggle') as HTMLElement;
      return within(toggle).getByRole('button', { name });
    };

    fireEvent.click(toggleBtn('负责人'));

    const swimlane = screen.getByTestId('pv-swimlane');
    await waitFor(() => {
      expect(swimlane.querySelector('.pactor-agent-kanban')?.getAttribute('data-group-by')).toBe('assignee');
    });
    expect(toggleBtn('负责人').getAttribute('aria-pressed')).toBe('true');
    expect(toggleBtn('状态').getAttribute('aria-pressed')).toBe('false');

    const heads = Array.from(swimlane.querySelectorAll('.pactor-agent-kanban__swimlane-heads .pactor-agent-kanban__col-name')).map(
      (el) => el.textContent?.trim(),
    );
    expect(heads).toEqual(['执行中', '待审核', '阻塞', '已完成']);

    const laneLabels = Array.from(swimlane.querySelectorAll('.pactor-agent-kanban__lane-label strong')).map((el) => el.textContent);
    expect(laneLabels).toEqual(expect.arrayContaining(['张三', '陈工', '测试 Bot']));

    const u2Cell = swimlane.querySelector('[data-lane-assignee="u-2"][data-column-id="active"]') as HTMLElement;
    expect(u2Cell?.querySelector('[data-card-id="t2"]')).toBeTruthy();

    const t2Card = () => swimlane.querySelector('[data-card-id="t2"]') as HTMLElement;
    const t2Btn = () => t2Card().querySelector('.pactor-agent-kanban__card-btn') as HTMLElement;
    fireEvent.keyDown(t2Btn(), { key: ' ' });
    expect(t2Card().getAttribute('data-lifted')).toBe('true');
    fireEvent.keyDown(t2Btn(), { key: 'ArrowDown', shiftKey: true });
    fireEvent.keyDown(t2Btn(), { key: 'Enter' });

    await waitFor(() => {
      const patch = mock.calls.find((c) => c.method === 'PATCH' && c.url === '/api/v1/tasks/t2');
      expect(patch?.body?.assigneeId).toBe('b-1');
    });
    expect(mock.calls.some((c) => c.method === 'POST' && c.url === '/api/tasks/commands' && c.body?.itemId === 't2')).toBe(false);

    await waitFor(() => {
      const b1Cell = screen.getByTestId('pv-swimlane').querySelector('[data-lane-assignee="b-1"][data-column-id="active"]') as HTMLElement;
      expect(b1Cell?.querySelector('[data-card-id="t2"]')).toBeTruthy();
    });

    fireEvent.click(toggleBtn('状态'));
    await waitFor(() => {
      expect(screen.getByTestId('pv-swimlane').querySelector('.pactor-agent-kanban')?.getAttribute('data-group-by')).toBe('status');
    });
    expect(screen.getByTestId('pv-swimlane').querySelector('.pactor-agent-kanban__board [data-card-id="t2"]')).toBeTruthy();
  });

  it('看板筛选栏支持优先级、标签、负责人筛选与关键词搜索', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    const swimlane = await screen.findByTestId('pv-swimlane');
    await waitFor(() => expect(swimlane.querySelector('[data-card-id="t2"]')).toBeTruthy());

    const visibleIds = () =>
      Array.from(swimlane.querySelectorAll('[data-card-id]')).map((el) => el.getAttribute('data-card-id')).sort();

    const pickFilterOption = async (filterName: string, optionName: string) => {
      fireEvent.click(swimlane.querySelector(`.pactor-agent-kanban__filter-btn[aria-label="${filterName}"]`) as HTMLElement);
      const listbox = await screen.findByRole('listbox', { name: filterName });
      fireEvent.click(within(listbox).getByRole('option', { name: new RegExp(optionName) }));
    };

    await pickFilterOption('优先级', '紧急');
    await waitFor(() => expect(visibleIds()).toEqual(['t2']));
    fireEvent.click(document.querySelector('.pactor-agent-kanban__filter-clear') as HTMLElement);
    await waitFor(() => expect(visibleIds()).toContain('t3'));

    await pickFilterOption('标签', '前端体验');
    await waitFor(() => expect(visibleIds()).toEqual(['t2']));
    fireEvent.click(document.querySelector('.pactor-agent-kanban__filter-clear') as HTMLElement);
    await waitFor(() => expect(visibleIds()).toContain('t5'));

    await pickFilterOption('负责人', '陈工');
    await waitFor(() => expect(visibleIds()).toEqual(['t2']));
    fireEvent.click(document.querySelector('.pactor-agent-kanban__filter-clear') as HTMLElement);
    await waitFor(() => expect(visibleIds()).toEqual(expect.arrayContaining(['t2', 't3', 't5'])));

    const search = screen.getByRole('textbox', { name: '按标题或编号筛选任务' });
    fireEvent.change(search, { target: { value: '回归' } });
    await waitFor(() => expect(visibleIds()).toEqual(['t5']));
  });

  it('列表视图删除任务使用 Popconfirm，取消不删除、确认后才调用 DELETE', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await screen.findByTestId('pv-swimlane');

    fireEvent.click(screen.getByRole('radio', { name: '列表' }));
    const row = await waitFor(() => {
      const el = screen.getByTestId('pv-list').querySelector('tr[data-row="t1"]') as HTMLElement;
      expect(el).toBeTruthy();
      return el;
    });

    fireEvent.click(within(row).getByRole('button', { name: '删除 项目计划' }));
    const titleEl = document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement;
    expect(titleEl?.textContent).toContain('项目计划');
    let popBox = titleEl.closest('[data-slot="popover-content"]') as HTMLElement;
    fireEvent.click(within(popBox).getByRole('button', { name: '取消' }));
    expect(mock.calls.some((c) => c.method === 'DELETE')).toBe(false);

    fireEvent.click(within(row).getByRole('button', { name: '删除 项目计划' }));
    const titleEl2 = await waitFor(() => {
      const el = document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement;
      expect(el).toBeTruthy();
      return el;
    });
    popBox = titleEl2.closest('[data-slot="popover-content"]') as HTMLElement;
    fireEvent.click(within(popBox).getByRole('button', { name: '删除' }));

    await waitFor(() => expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/t1'))).toBe(true));
  });

  it('五种展现形式全部切换成功且列表视图使用 DataTable（不含旧列表与表格）', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('发布执行'));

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
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('发布执行'));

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

    fireEvent.click(within(screen.getByTestId('project-toolbar')).getByRole('button', { name: '新建' }));
    const createDialog = await screen.findByTestId('project-create-dialog');
    expect(createDialog.getAttribute('data-slot')).toBe('dialog-content');
    const quickInput = within(createDialog).getByLabelText('项目内快捷新建');
    fireEvent.change(quickInput, { target: { value: 'Alpha 冒烟任务' } });
    fireEvent.click(within(createDialog).getByRole('button', { name: '确认新建' }));
    await waitFor(() => expect(screen.queryByTestId('project-create-dialog')).toBeNull());
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url === '/api/v1/tasks' && c.body?.title === 'Alpha 冒烟任务' && c.body?.projectId === 'proj-alpha')).toBe(true));
  });

  it('分组切换、保存并应用视图配置', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('发布执行'));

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
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('发布执行'));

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

  it('项目详情入口、全部项目列表与 URL 深链均可查看项目详情', async () => {
    const mock = makeProjectFetcher();
    const { unmount } = render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await screen.findByTestId('project-topbar');
    fireEvent.click(await screen.findByRole('button', { name: '项目详情' }));
    const dialog1 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog1).getByText('Alpha 发布')).toBeTruthy());
    fireEvent.click(within(dialog1).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    fireEvent.click(screen.getByRole('radio', { name: '概览' }));
    const overviewProjects = await screen.findByTestId('project-overview-projects');
    await waitFor(() => expect(within(overviewProjects).getByRole('button', { name: 'Beta 运营' })).toBeTruthy());
    fireEvent.click(within(overviewProjects).getByRole('button', { name: 'Beta 运营' }));
    const dialog2 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog2).getByText('Beta 运营')).toBeTruthy());
    fireEvent.click(within(dialog2).getByRole('button', { name: '进入项目工作台' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());
    expect(within(screen.getByTestId('project-topbar')).getByRole('combobox').textContent).toContain('Beta 运营');
    unmount();

    window.history.pushState({}, '', '/projects?projectId=proj-beta&detail=1');
    render(<ProjectWorkbench fetcher={makeProjectFetcher().fetcher} />);
    const dialog3 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog3).getByText('Beta 运营')).toBeTruthy());
  });

  it('泳道卡片上的项目链接可点击查看所属项目详情（含全部项目范围）', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    const swimlane = await screen.findByTestId('pv-swimlane');
    await waitFor(() => expect(swimlane.textContent).toContain('发布执行'));

    const cardLink = await within(swimlane).findByTestId('swimlane-project-link-t2');
    fireEvent.click(within(cardLink).getByRole('button', { name: 'Alpha 发布' }));
    const dialog1 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog1).getByText('Alpha 发布')).toBeTruthy());
    fireEvent.click(within(dialog1).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    const topbar = screen.getByTestId('project-topbar');
    fireEvent.click(within(topbar).getByRole('combobox'));
    await waitFor(() => {
      expect(Array.from(document.querySelectorAll('[role="option"]')).some((o) => o.textContent?.trim() === '全部项目')).toBe(true);
    });
    const allOption = Array.from(document.querySelectorAll('[role="option"]')).find(
      (o) => o.textContent?.trim() === '全部项目',
    ) as HTMLElement;
    fireEvent.pointerDown(allOption, { button: 0, pointerType: 'mouse' });
    fireEvent.click(allOption);

    await waitFor(() => expect(screen.getByTestId('swimlane-project-link-t6').textContent).toContain('Beta 运营'));
    fireEvent.click(within(screen.getByTestId('swimlane-project-link-t6')).getByRole('button', { name: 'Beta 运营' }));
    const dialog2 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog2).getByText('Beta 运营')).toBeTruthy());
  });

  it('列表、甘特、日历视图内的项目链接均可点击打开项目详情弹窗', async () => {
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('发布执行'));

    fireEvent.click(screen.getByRole('radio', { name: '列表' }));
    const listView = screen.getByTestId('pv-list');
    expect(listView.textContent).toContain('所属项目');
    const anchor = await waitFor(() => {
      const found = Array.from(listView.querySelectorAll('a.pactor-agent-table__link')).find(
        (a) => a.getAttribute('href')?.includes('projectId=proj-alpha'),
      ) as HTMLAnchorElement | undefined;
      expect(found).toBeTruthy();
      return found!;
    });
    expect(anchor.textContent).toContain('Alpha 发布');
    fireEvent.click(anchor);
    const dialog1 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog1).getByText('Alpha 发布')).toBeTruthy());
    fireEvent.click(within(dialog1).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    fireEvent.click(within(screen.getByTestId('list-project-links')).getByRole('button', { name: 'Alpha 发布' }));
    const dialog2 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog2).getByText('Alpha 发布')).toBeTruthy());
    fireEvent.click(within(dialog2).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    fireEvent.click(screen.getByRole('radio', { name: '甘特' }));
    const ganttView = await screen.findByTestId('pv-gantt');
    fireEvent.click(within(ganttView).getByRole('button', { name: 'Alpha 发布' }));
    const dialog3 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog3).getByText('Alpha 发布')).toBeTruthy());
    fireEvent.click(within(dialog3).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    fireEvent.click(screen.getByRole('radio', { name: '日历' }));
    const calendarView = screen.getByTestId('pv-calendar');
    fireEvent.click(within(calendarView).getByRole('button', { name: 'Alpha 发布' }));
    const dialog4 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog4).getByText('Alpha 发布')).toBeTruthy());
  });

  it('列表、泳道、甘特、日历与概览点击单条任务跳转到新任务详情页，项目链接仍开弹窗', async () => {
    const onNavigate = vi.fn();
    const mock = makeProjectFetcher();
    render(<ProjectWorkbench fetcher={mock.fetcher} onNavigate={onNavigate} />);
    await waitFor(() => expect(screen.getByTestId('pv-swimlane').textContent).toContain('发布执行'));

    fireEvent.click(within(screen.getByTestId('swimlane-project-link-t2')).getByRole('button', { name: 'Alpha 发布' }));
    await screen.findByTestId('project-detail-dialog');
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByTestId('project-detail-dialog')).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    fireEvent.click(document.querySelector('[data-card-id="t2"] .pactor-agent-kanban__card-btn') as HTMLElement);
    expect(onNavigate).toHaveBeenLastCalledWith('/tasks/detail?taskId=t2');
    expect(screen.queryByTestId('task-detail-page')).toBeNull();

    fireEvent.click(screen.getByRole('radio', { name: '列表' }));
    await waitFor(() => expect(screen.getByTestId('pv-list').textContent).toContain('项目计划'));
    const row = screen.getByTestId('pv-list').querySelector('tr[data-row="t1"]') as HTMLElement;
    fireEvent.click(row.querySelector('.pactor-agent-table__title') as HTMLElement);
    expect(onNavigate).toHaveBeenLastCalledWith('/tasks/detail?taskId=t1');
    onNavigate.mockClear();

    fireEvent.click(within(row).getByRole('button', { name: /打开/ }));
    expect(onNavigate).toHaveBeenCalledWith('/tasks/detail?taskId=t1');

    fireEvent.click(screen.getByRole('radio', { name: '甘特' }));
    await screen.findByTestId('pv-gantt');
    await waitFor(() => expect(document.querySelector('.pactor-agent-gantt__task-head')).toBeTruthy());
    fireEvent.click(document.querySelector('.pactor-agent-gantt__task-head') as HTMLElement);
    expect(onNavigate).toHaveBeenCalledWith(expect.stringMatching(/^\/tasks\/detail\?taskId=/));

    fireEvent.click(screen.getByRole('radio', { name: '日历' }));
    await waitFor(() => expect(document.querySelector('[data-month-event="t3"]')).toBeTruthy());
    fireEvent.click(document.querySelector('[data-month-event="t3"]') as HTMLElement);
    expect(onNavigate).toHaveBeenLastCalledWith('/tasks/detail?taskId=t3');

    fireEvent.click(screen.getByRole('radio', { name: '概览' }));
    const overview = screen.getByTestId('pv-overview');
    fireEvent.click(within(overview).getByRole('button', { name: '项目计划' }));
    expect(onNavigate).toHaveBeenLastCalledWith('/tasks/detail?taskId=t1');
  });
});
