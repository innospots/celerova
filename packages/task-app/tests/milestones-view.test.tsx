// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { MilestonesView } from '../src/frontend/components/MilestonesView';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

interface RecordedCall { url: string; method: string; body?: Record<string, unknown> }

function makeSummary(completed = 0, total = 0) {
  return {
    totalCount: total, effectiveTotal: total, completedCount: completed,
    completionRate: total > 0 ? completed / total : null,
    byCategory: { todo: total - completed, active: 0, waiting: 0, review: 0, blocked: 0, done: completed, canceled: 0 },
    overdueCount: 0, unscheduledCount: total - completed, unexemptedCanceledCount: 0,
    remainingRequiredCount: total - completed, estimatedCount: 0, unestimatedCount: total, estimateSum: null,
  };
}

function makeMilestoneFetcher() {
  const calls: RecordedCall[] = [];
  let milestone = {
    id: 'ms-1', projectId: 'proj-default', title: 'V1 发布', lifecycle: 'active', version: 2, targetDay: '2027-01-30',
    ownerId: 'u-1', archivedAt: null as string | null, acceptanceVersion: 1,
    summary: makeSummary(1, 2), health: { level: 'normal', reasons: [] as string[], isTargetOverdue: false },
  };
  let members = [
    { id: 't-done', code: 'T-1', title: '已完成任务', statusCategory: 'done', dueDate: null, estimate: 5, version: 2, milestoneLink: { taskId: 't-done', relationRole: 'primary', required: true, exempted: false } },
    { id: 't-todo', code: 'T-2', title: '进行中任务', statusCategory: 'todo', dueDate: null, estimate: null, version: 1, milestoneLink: { taskId: 't-todo', relationRole: 'member', required: true, exempted: false } },
  ];
  const projectTasks = [
    { id: 't-done', title: '已完成任务' },
    { id: 't-cand', title: '项目候选任务' },
  ];
  let failNextAchieve = true;

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url === '/api/v1/projects' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ projects: [{ id: 'proj-default', name: '默认项目' }] }) } as Response;
    }
    if (url === '/api/v1/members' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ members: [{ id: 'u-1', name: '演示管理员' }] }) } as Response;
    }
    if (/^\/api\/v1\/projects\/[^/]+\/members$/.test(url) && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ members: [{ id: 'u-1', name: '演示管理员', kind: 'user', role: 'admin' }] }) } as Response;
    }
    if (/^\/api\/v1\/projects\/[^/]+$/.test(url) && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ project: { id: 'proj-default', name: '默认项目', visibility: 'public', status: 'active', ownerId: 'u-1', version: 1 } }) } as Response;
    }
    if (url.startsWith('/api/v1/tasks') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ rows: [] }) } as Response;
    }
    if (url.startsWith('/api/v1/milestones?') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ milestones: [milestone] }) } as Response;
    }
    if (url === '/api/v1/milestones' && method === 'POST') {
      milestone = { ...milestone, id: 'ms-created', title: String(body?.title), version: 1, lifecycle: 'not_started' };
      return { ok: true, status: 201, json: async () => ({ milestone }) } as Response;
    }
    if (/^\/api\/v1\/milestones\/[^/]+$/.test(url) && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ milestone }) } as Response;
    }
    if (/^\/api\/v1\/milestones\/[^/]+\/tasks$/.test(url) && method === 'GET') {
      const cat = new URL('http://x' + url).searchParams.get('category');
      const rows = cat ? members.filter((t) => t.statusCategory === cat) : members;
      return { ok: true, status: 200, json: async () => ({ rows, rowCount: rows.length, milestone }) } as Response;
    }
    if (url === '/api/v1/milestones/ms-1/tasks' && method === 'POST') {
      if (Array.isArray(body?.taskIds)) {
        for (const tid of body!.taskIds as string[]) {
          if (!members.some((t) => t.id === tid)) {
            members.push({ id: tid, code: 'T-3', title: '项目候选任务', statusCategory: 'todo', dueDate: null, estimate: null, version: 1, milestoneLink: { taskId: tid, relationRole: body.primary ? 'primary' : 'member', required: true, exempted: false } });
          }
        }
      }
      const newTitles = (body?.newTasks as Array<{ title: string }> | undefined) ?? [];
      newTitles.forEach((nt, i) => {
        members.push({ id: `t-quick-${i}`, code: 'T-9', title: nt.title, statusCategory: 'todo', dueDate: null, estimate: null, version: 1, milestoneLink: { taskId: `t-quick-${i}`, relationRole: 'member', required: true, exempted: false } });
      });
      milestone = { ...milestone, version: milestone.version + 1, summary: makeSummary(1, members.length) };
      return { ok: true, status: 200, json: async () => ({ ok: true, milestone, linkedTaskIds: ['t-cand'] }) } as Response;
    }
    if (url.startsWith('/api/v1/milestones/ms-1/tasks/') && method === 'DELETE') {
      const tid = url.split('/').pop()!;
      members = members.filter((t) => t.id !== tid);
      milestone = { ...milestone, version: milestone.version + 1 };
      return { ok: true, status: 200, json: async () => ({ ok: true, milestone }) } as Response;
    }
    if (/^\/api\/v1\/milestones\/[^/]+$/.test(url) && method === 'PATCH') {
      if (body?.lifecycle === 'achieved' && failNextAchieve) {
        failNextAchieve = false;
        return { ok: false, status: 422, json: async () => ({ error: 'guard_rejected', reason: 'milestone_required_tasks_unfinished' }) } as Response;
      }
      milestone = {
        ...milestone,
        title: body?.title !== undefined ? String(body.title) : milestone.title,
        targetDay: body?.targetDay !== undefined && body.targetDay !== null ? String(body.targetDay) : milestone.targetDay,
        lifecycle: String(body?.lifecycle ?? milestone.lifecycle),
        version: milestone.version + 1,
      };
      return { ok: true, status: 200, json: async () => ({ milestone }) } as Response;
    }
    if (url === '/api/tasks/query' && method === 'POST') {
      return { ok: true, status: 200, json: async () => ({ rows: projectTasks, rowCount: projectTasks.length }) } as Response;
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => {
  toastManager.close();
  cleanup();
});

async function pickDayFromDatePicker(trigger: HTMLElement, offset = 3): Promise<string> {
  fireEvent.click(trigger);
  const cells = await screen.findAllByRole('gridcell');
  const available = cells.filter((el) => el.classList.contains('pactor-cal-day') && !el.hasAttribute('data-outside'));
  expect(available.length).toBeGreaterThan(offset);
  const chosen = available[offset]!;
  const iso = chosen.getAttribute('data-date')!;
  fireEvent.click(chosen);
  return iso;
}

describe('MilestonesView 里程碑管理页面', () => {
  it('加载列表与汇总，新建里程碑表单 POST 成功', async () => {
    const { fetcher, calls } = makeMilestoneFetcher();
    render(<><Toaster /><MilestonesView fetcher={fetcher} /></>);

    await screen.findByTestId('milestones-view');
    const header = screen.getByTestId('milestones-header');
    expect(header.tagName).toBe('HEADER');
    expect(header.classList.contains('app-sticky-head')).toBe(true);
    expect(within(header).getByRole('heading', { name: '里程碑' })).toBeTruthy();
    expect(header.querySelector('[data-testid="milestone-project-filter"]')).toBeNull();
    const filterBlock = screen.getByTestId('milestones-filters');
    expect(filterBlock.previousElementSibling).toBe(header);
    expect(filterBlock.contains(screen.getByTestId('milestone-project-filter'))).toBe(true);
    expect(filterBlock.contains(screen.getByTestId('milestone-lifecycle-filter'))).toBe(true);
    expect(header.querySelector('.pactor-agent-table')).toBeNull();
    const tableBox = screen.getByTestId('milestones-table');
    await waitFor(() => expect(tableBox.querySelector('.pactor-agent-table')).toBeTruthy());
    expect(tableBox.querySelector('tr[data-row="ms-1"]')).toBeTruthy();
    await waitFor(() => expect(screen.getByText('V1 发布')).toBeTruthy());
    expect(screen.getByText(/1\/2/)).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('open-create-milestone')).getByRole('button'));
    const createPanel = await screen.findByTestId('create-milestone-panel');
    expect(createPanel.closest('[data-slot="drawer-content"]')).toBeTruthy();
    expect(createPanel.querySelectorAll('textarea')).toHaveLength(2);
    expect(within(createPanel).getAllByRole('combobox').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByLabelText('里程碑名称').getAttribute('id')).toBe('ms-create-title');
    fireEvent.change(screen.getByLabelText('里程碑名称'), { target: { value: 'Q2 里程碑' } });
    const createDateTrigger = document.getElementById('ms-create-target-day') as HTMLElement;
    expect(createDateTrigger.getAttribute('data-slot')).toBe('datepicker-trigger');
    const pickedDay = await pickDayFromDatePicker(createDateTrigger, 3);
    fireEvent.click(screen.getByRole('button', { name: '创建里程碑' }));

    await waitFor(() => {
      const post = calls.find((c) => c.url === '/api/v1/milestones' && c.method === 'POST');
      expect(post).toBeTruthy();
      expect(post!.body).toMatchObject({ title: 'Q2 里程碑', targetDay: pickedDay });
    });
    await screen.findByText('里程碑已创建');
  });

  it('详情加载成员任务、候选加入、快速建任务、达成守卫错误展示与重试、移出不删任务', async () => {
    const { fetcher, calls } = makeMilestoneFetcher();
    const { container } = render(<><Toaster /><MilestonesView fetcher={fetcher} /></>);

    await waitFor(() => expect(screen.getByText('V1 发布')).toBeTruthy());
    fireEvent.click(screen.getByText('V1 发布'));

    await screen.findByTestId('milestone-detail');
    await waitFor(() => expect(document.querySelector('[data-milestone-task="t-todo"]')).not.toBeNull());
    expect(document.querySelector('[data-milestone-task="t-cand"]')).toBeNull();

    // 加入候选任务
    await waitFor(() => expect(document.querySelector('[data-candidate-id] [role="checkbox"]')).not.toBeNull());
    const candBox = document.querySelector('[data-candidate-id="t-cand"] [role="checkbox"]') as HTMLElement;
    fireEvent.click(candBox);
    fireEvent.click(screen.getByRole('button', { name: '加入选中任务' }));
    await waitFor(() => {
      expect(document.querySelector('[data-milestone-task="t-cand"]')).not.toBeNull();
    });
    const addCall = calls.find((c) => c.url === '/api/v1/milestones/ms-1/tasks' && c.method === 'POST' && Array.isArray(c.body?.taskIds));
    expect(addCall?.body).toMatchObject({ taskIds: ['t-cand'] });
    expect(typeof addCall?.body?.expectedVersion).toBe('number');

    // 快速建任务并归集
    fireEvent.change(screen.getByLabelText('里程碑内新建任务标题'), { target: { value: '快建子任务' } });
    fireEvent.click(screen.getByRole('button', { name: '快速创建并加入' }));
    await screen.findByText('快建子任务');
    const quickCall = calls.find((c) => c.url === '/api/v1/milestones/ms-1/tasks' && c.method === 'POST' && Array.isArray(c.body?.newTasks));
    expect(quickCall?.body?.newTasks).toEqual([{ title: '快建子任务' }]);

    // 移出关联：调用 DELETE，任务行从成员列表消失
    const candRow = document.querySelector('[data-milestone-task="t-cand"]') as HTMLElement;
    fireEvent.click(within(candRow).getAllByRole('button', { name: '移出' }).find((el) => el.tagName === 'BUTTON')!);
    const pcBox = (document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement)?.closest('[data-slot="popover-content"]') as HTMLElement;
    expect(pcBox).toBeTruthy();
    fireEvent.click(within(pcBox).getByRole('button', { name: '移出' }));
    await waitFor(() => expect(document.querySelector('[data-milestone-task="t-cand"]')).toBeNull());
    expect(calls.some((c) => c.method === 'DELETE' && c.url.includes('/tasks/t-cand'))).toBe(true);

    // 达成第一次被守卫 422 拒绝并展示友好中文原因；重试成功
    fireEvent.click(screen.getByRole('button', { name: '确认达成' }));
    await waitFor(() => {
      const errorToasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="error"]'));
      expect(errorToasts.some((el) => el.textContent?.includes('还有 3 项必做任务未完成，完成或豁免后才能确认达成'))).toBe(true);
      expect(errorToasts.some((el) => el.textContent?.includes('milestone_required_tasks_unfinished'))).toBe(false);
    });
    expect(document.body.querySelector('[data-slot="message"]')).toBeTruthy();
    expect(document.body.querySelector('[role="alert"]')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '确认达成' }));
    await waitFor(() => {
      const detail = screen.getByTestId('milestone-detail');
      expect(within(detail).getByText('已达成')).toBeTruthy();
    });
    await screen.findByText('里程碑已确认达成');
  });

  it('里程碑列表与详情中的所属项目名可点击查看项目详情', async () => {
    const { fetcher } = makeMilestoneFetcher();
    render(<><Toaster /><MilestonesView fetcher={fetcher} /></>);
    await screen.findByTestId('milestones-view');
    await waitFor(() => expect(document.querySelector('tr[data-row="ms-1"]')).not.toBeNull());

    const row = document.querySelector('tr[data-row="ms-1"]') as HTMLElement;
    fireEvent.click(within(row).getByText('默认项目'));
    const dialog1 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog1).getByText('默认项目')).toBeTruthy());
    fireEvent.click(within(dialog1).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('project-detail-dialog')).toBeNull());

    fireEvent.click(within(row).getByText('V1 发布'));
    const detailBox = await screen.findByTestId('milestone-detail');
    expect(detailBox.getAttribute('data-slot')).toBe('drawer-content');
    fireEvent.click(within(detailBox).getByRole('button', { name: '默认项目' }));
    const dialog2 = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog2).getByText('默认项目')).toBeTruthy());
  });

  it('详情与编辑均在 Drawer 抽屉内完成并保存修改', async () => {
    const { fetcher, calls } = makeMilestoneFetcher();
    render(<><Toaster /><MilestonesView fetcher={fetcher} /></>);

    await waitFor(() => expect(document.querySelector('tr[data-row="ms-1"]')).not.toBeNull());
    const row = document.querySelector('tr[data-row="ms-1"]') as HTMLElement;
    fireEvent.click(within(row).getByText('V1 发布'));

    const detail = await screen.findByTestId('milestone-detail');
    expect(detail.getAttribute('data-slot')).toBe('drawer-content');
    await waitFor(() => expect(detail.textContent).toContain('进行中任务'));

    fireEvent.click(within(detail).getByRole('button', { name: '编辑信息' }));
    const editPanel = screen.getByTestId('milestone-edit-panel');
    expect(editPanel.closest('[data-slot="drawer-content"]')).toBe(detail);
    const editBtns = Array.from(editPanel.querySelectorAll('button[data-slot="button"]'));
    expect(editBtns.length).toBe(2);
    expect(editBtns.every((b) => !b.className.includes('pactor-control-height-sm'))).toBe(true);
    const editDateTrigger = document.getElementById('ms-edit-target-day') as HTMLElement;
    expect(editDateTrigger.getAttribute('data-slot')).toBe('datepicker-trigger');
    expect(editDateTrigger.className.includes('pactor-control-height-sm')).toBe(false);
    expect(editPanel.querySelector('input#ms-edit-target-day')).toBeNull();
    fireEvent.click(within(editPanel).getByRole('button', { name: '取消编辑' }));
    expect(screen.queryByTestId('milestone-edit-panel')).toBeNull();
    expect(screen.getByTestId('milestone-detail')).toBeTruthy();

    fireEvent.click(within(screen.getByTestId('milestone-detail')).getByRole('button', { name: '编辑信息' }));
    const titleInput = within(detail).getByLabelText('编辑里程碑标题');
    expect(titleInput.closest('[data-slot="drawer-content"]')).toBe(detail);
    fireEvent.change(titleInput, { target: { value: 'V1 发布（修订）' } });
    const editPickedDay = await pickDayFromDatePicker(document.getElementById('ms-edit-target-day') as HTMLElement, 5);
    fireEvent.click(within(detail).getByRole('button', { name: '保存里程碑修改' }));

    await waitFor(() => {
      expect(calls.some((c) => c.method === 'PATCH' && c.url === '/api/v1/milestones/ms-1' && c.body?.title === 'V1 发布（修订）' && c.body?.targetDay === editPickedDay)).toBe(true);
    });
    await waitFor(() => expect(within(screen.getByTestId('milestone-detail')).getByText('V1 发布（修订）')).toBeTruthy());

    fireEvent.click(within(detail).getByRole('button', { name: '关闭详情' }));
    await waitFor(() => expect(screen.queryByTestId('milestone-detail')).toBeNull());
  });
});
