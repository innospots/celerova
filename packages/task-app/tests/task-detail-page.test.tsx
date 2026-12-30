// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster, toastManager } from '@pactor-app/ui/ui';
import type { ReactNode } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TaskDetailPage } from '../src/frontend/components/TaskDetailPage';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(() => {
  cleanup();
  toastManager.close();
  window.history.replaceState({}, '', '/');
});

interface SlotCtx {
  taskId: string;
  readOnly: boolean;
  setReviewStatus?: unknown;
  openModal: (content: ReactNode, title?: string) => void;
  openDrawer: (content: ReactNode, title?: string) => void;
}

function makeDetailFetcher(options?: { failTask?: boolean }) {
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  let description = '完成 Alpha 版本的灰度发布与验收';
  const iso = '2026-12-30T03:00:00.000Z';
  const ok = (data: unknown, status = 200) =>
    ({ ok: status < 300, status, json: async () => data }) as unknown as Response;

  const fetcher = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ url, method, body });

    if (url === '/api/v1/tasks/task-1' && method === 'GET') {
      if (options?.failTask) return ok({ error: 'not_found' }, 404);
      return ok({
        task: {
          id: 'task-1',
          code: 'ALP-101',
          title: '灰度发布验收',
          description,
          projectId: 'proj-alpha',
          typeId: 'Task',
          statusId: 'active',
          statusCategory: 'active',
          priority: 'high',
          estimate: 8,
          ownerId: 'u-1',
          assigneeId: 'u-2',
          startDate: '2026-12-28',
          dueDate: '2027-01-05',
          version: 3,
          createdAt: iso,
          updatedAt: iso,
        },
      });
    }
    if (url === '/api/v1/tasks/task-1' && method === 'PATCH') {
      if (body?.description !== undefined) description = String(body.description);
      return ok({ task: { id: 'task-1', title: '灰度发布验收', description, projectId: 'proj-alpha', statusCategory: 'active', version: 4 } });
    }
    if (url === '/api/tasks/commands' && method === 'POST') {
      return ok({ ok: true, task: { id: 'task-1', statusCategory: body?.targetColumnKey, version: 4 } });
    }
    if (url === '/api/v1/projects') return ok({ projects: [{ id: 'proj-alpha', name: 'Alpha 发布' }] });
    if (url === '/api/v1/members') {
      return ok({
        members: [
          { id: 'u-1', name: '张三', kind: 'user' },
          { id: 'u-2', name: '陈工', kind: 'user' },
        ],
      });
    }
    if (url === '/api/v1/tasks/task-1/children') {
      return ok({
        items: [
          { id: 'child-1', title: '联调支付网关', statusCategory: 'done', assigneeId: 'u-1' },
          { id: 'child-2', title: '核对回滚预案', statusCategory: 'active', assigneeId: 'u-2' },
        ],
        summary: { totalCount: 2, doneCount: 1, completionRate: 0.5 },
      });
    }
    if (url === '/api/v1/tasks/task-1/reviews') {
      return ok({
        reviews: [
          { id: 'rv-1', artifactId: 'art-1', artifactVersion: 1, criteria: '', status: 'pending', decision: null, reviewNote: '', version: 1, createdAt: iso, runId: 'run-1' },
        ],
      });
    }
    if (url === '/api/v1/tasks/task-1/artifacts') return ok({ artifacts: [] });
    if (url === '/api/v1/tasks/task-1/comments') {
      return ok({
        comments: [
          {
            id: 'c1', taskId: 'task-1', parentCommentId: null, body: '请确认灰度名单', kind: 'user',
            createdBy: 'u-2', authorName: '陈工', mentionPrincipalIds: [], createdAt: iso, updatedAt: iso,
            editedAt: null, deleted: false, version: 1,
            replies: [
              {
                id: 'c2', taskId: 'task-1', parentCommentId: 'c1', body: '已确认', kind: 'user',
                createdBy: 'u-1', authorName: '张三', mentionPrincipalIds: [], createdAt: iso, updatedAt: iso,
                editedAt: null, deleted: false, version: 1, replies: [],
              },
            ],
          },
        ],
      });
    }
    if (url === '/api/v1/tasks/task-1/watchers') return ok({ isWatching: false, watchers: [] });
    if (url === '/api/v1/tasks/task-1/activity') {
      return ok({ activities: [{ id: 'act-1', taskId: 'task-1', kind: 'comment.created', actorId: 'u-2', createdAt: iso, payload: {} }] });
    }
    if (url === '/api/v1/tasks/task-1/runs') {
      return ok({
        runs: [
          { id: 'run-1', taskId: 'task-1', agentProfileId: 'prof-1', botName: '发布 Bot', status: 'succeeded', attempt: 1, maxAttempts: 3, version: 1, progress: 100, hasLease: false, leaseValid: false, createdAt: iso },
        ],
        activeRun: null,
      });
    }
    if (url === '/api/v1/runs/run-1') {
      return ok({
        run: { id: 'run-1', status: 'succeeded' },
        events: [{ id: 'ev-1', attempt: 1, type: 'log', message: '灰度环境部署完成', isStale: false, createdAt: iso }],
      });
    }
    if (url === '/api/v1/agent-profiles') return ok({ profiles: [] });
    if (url === '/api/v1/tasks/task-1/relations') return ok({ relations: [] });
    if (url === '/api/v1/tasks?limit=100' || url === '/api/v1/tasks?limit=500') return ok({ rows: [], rowCount: 0 });
    if (url.startsWith('/api/v1/projects/proj-alpha/members')) return ok({ members: [] });
    return ok({});
  });

  return { fetcher, calls };
}

describe('TaskDetailPage（独立三栏任务详情页）', () => {
  it('渲染左栏属性/状态、中栏目标/步骤/交付/审核、右栏权限与动态，支持页签切换', async () => {
    const mock = makeDetailFetcher();
    render(<TaskDetailPage taskId="task-1" fetcher={mock.fetcher} />);

    const root = await screen.findByTestId('task-detail-page');
    await waitFor(() => expect(within(root).getByTestId('task-detail-goal').textContent).toContain('完成 Alpha 版本的灰度发布与验收'));

    expect(root.getAttribute('data-task-id')).toBe('task-1');
    expect(root.classList.contains('td-page-lock')).toBe(true);
    const left = within(root).getByTestId('task-detail-left');
    expect(left.classList.contains('td-side-col')).toBe(true);
    expect(within(root).getByTestId('task-detail-center').classList.contains('td-center-col')).toBe(true);
    expect(within(root).getByTestId('task-detail-right').classList.contains('td-side-col')).toBe(true);
    expect(within(left).getByTestId('task-detail-core-status').textContent).toContain('进行中');
    expect(left.textContent).toContain('灰度发布验收');
    expect(left.textContent).toContain('负责人');
    expect(left.textContent).toContain('张三');
    expect(within(left).getByRole('button', { name: 'Alpha 发布' })).toBeTruthy();

    const steps = within(root).getByTestId('task-detail-steps');
    expect(steps.textContent).toContain('联调支付网关');
    expect(steps.textContent).toContain('核对回滚预案');

    expect(within(root).getByTestId('task-detail-review-summary').textContent).toContain('待审核');
    const governance = within(root).getByTestId('task-detail-governance');
    expect(governance.textContent).toContain('可编辑');
    expect(governance.textContent).toContain('待审核');

    const activity = within(root).getByTestId('task-detail-activity');
    await waitFor(() => expect(activity.textContent).toContain('发表评论'));
    expect(activity.textContent).toContain('run-1');

    // 默认协作页签：评论与回复按 taskId 和 parentCommentId 关联展示
    await waitFor(() => expect(screen.getByTestId('task-collaboration-panel').getAttribute('data-task-id')).toBe('task-1'));
    expect(document.querySelector('[data-comment-id="c1"]')?.textContent).toContain('请确认灰度名单');
    expect(document.querySelector('[data-comment-id="c2"]')?.textContent).toContain('已确认');
  });

  it('点击右栏运行条目按 Run ID 聚焦运行记录与事件', async () => {
    const mock = makeDetailFetcher();
    render(<TaskDetailPage taskId="task-1" fetcher={mock.fetcher} />);
    await screen.findByTestId('task-detail-page');
    const runTrigger = await screen.findByTestId('activity-run-run-1');
    fireEvent.click(runTrigger);

    const focusBanner = await screen.findByTestId('runs-focus-run');
    expect(focusBanner.textContent).toContain('run-1');
    await waitFor(() => {
      expect(document.querySelector('[data-run-events="run-1"]')?.textContent).toContain('灰度环境部署完成');
    });
    expect(mock.calls.some((c) => c.url === '/api/v1/runs/run-1' && c.method === 'GET')).toBe(true);

    fireEvent.click(within(focusBanner).getByRole('button', { name: '查看全部运行' }));
    await waitFor(() => expect(screen.queryByTestId('runs-focus-run')).toBeNull());
  });

  it('插件可注册中间卡片、右栏、页签、操作按钮并打开弹窗/抽屉，但不能覆盖核心只读权限与审核状态', async () => {
    const mock = makeDetailFetcher();
    const components: Record<string, (props: { slotContext: SlotCtx }) => ReactNode> = {
      ExtMiddle: ({ slotContext }) => <div data-testid="ext-middle">中间扩展 · {slotContext.taskId}</div>,
      ExtRight: ({ slotContext }) => (
        <div data-testid="ext-right">右栏扩展 · 插件视角只读={String(slotContext.readOnly)} · setter={String(typeof slotContext.setReviewStatus)}</div>
      ),
      ExtTab: () => <div data-testid="ext-tab">质量检查扩展内容</div>,
      ExtActions: ({ slotContext }) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" onClick={() => slotContext.openModal(<div data-testid="plugin-modal-body">插件弹层正文</div>, '插件弹窗标题')}>打开扩展弹窗</button>
          <button type="button" onClick={() => slotContext.openDrawer(<div data-testid="plugin-drawer-body">插件抽屉正文</div>, '插件抽屉标题')}>打开扩展抽屉</button>
        </div>
      ),
      ExtDialogRegistry: () => <div data-testid="ext-dialog-registry" />,
    };
    const registry = { has: (n: string) => n in components, get: (n: string) => components[n] };

    render(
      <TaskDetailPage
        taskId="task-1"
        fetcher={mock.fetcher}
        readOnly
        slotComponents={registry}
        slotContributions={{
          'detail.main.afterDescription': [{ componentId: 'ExtMiddle' }],
          'detail.right': [{ componentId: 'ExtRight', readOnly: false }],
          'detail.tabs': [{ componentId: 'ExtTab', binding: { label: '质量检查' } }],
          'detail.actions': [{ componentId: 'ExtActions' }],
          'dialog.registry': [{ componentId: 'ExtDialogRegistry' }],
        }}
      />,
    );

    await screen.findByTestId('ext-middle');
    expect(screen.getByTestId('ext-middle').textContent).toContain('task-1');
    expect(screen.getByTestId('ext-right').textContent).toContain('插件视角只读=true');
    expect(screen.getByTestId('ext-right').textContent).toContain('setter=undefined');
    expect(screen.getByTestId('ext-dialog-registry')).toBeTruthy();

    // 核心只读权限、核心状态、核心审核状态不被插件 binding / readOnly 覆盖
    expect(screen.getByTestId('task-detail-governance').textContent).toContain('只读');
    expect(screen.getByTestId('task-detail-core-status').textContent).toContain('进行中');
    expect(screen.getByTestId('task-detail-review-summary').textContent).toContain('待审核');

    fireEvent.click(screen.getByRole('tab', { name: '质量检查' }));
    expect(await screen.findByTestId('ext-tab')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '打开扩展弹窗' }));
    const modal = await screen.findByTestId('task-detail-plugin-modal');
    expect(within(modal).getByTestId('plugin-modal-body').textContent).toBe('插件弹层正文');
    expect(within(modal).getByText('插件弹窗标题')).toBeTruthy();
    fireEvent.click(within(modal).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('task-detail-plugin-modal')).toBeNull());

    fireEvent.click(screen.getByRole('button', { name: '打开扩展抽屉' }));
    const drawer = await screen.findByTestId('task-detail-plugin-drawer');
    expect(within(drawer).getByTestId('plugin-drawer-body').textContent).toBe('插件抽屉正文');
    fireEvent.click(within(drawer).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('task-detail-plugin-drawer')).toBeNull());
  });

  it('可编辑目标并保存，核心状态按钮走任务状态流转命令', async () => {
    const mock = makeDetailFetcher();
    render(<TaskDetailPage taskId="task-1" fetcher={mock.fetcher} />);
    const goal = await screen.findByTestId('task-detail-goal');
    await waitFor(() => expect(goal.textContent).toContain('完成 Alpha 版本的灰度发布与验收'));

    fireEvent.click(within(goal).getByRole('button', { name: '编辑目标' }));
    const ta = within(goal).getByRole('textbox') as HTMLTextAreaElement;
    fireEvent.change(ta, { target: { value: '新目标：完成生产灰度全量发布' } });
    fireEvent.click(within(goal).getByRole('button', { name: '保存目标' }));

    await waitFor(() => expect(goal.textContent).toContain('新目标：完成生产灰度全量发布'));
    expect(mock.calls.some((c) => c.url === '/api/v1/tasks/task-1' && c.method === 'PATCH' && c.body?.description === '新目标：完成生产灰度全量发布' && c.body?.expectedVersion === 3)).toBe(true);

    fireEvent.click(within(screen.getByTestId('task-detail-status-actions')).getByRole('button', { name: '提交审核' }));
    await waitFor(() => {
      expect(mock.calls.some((c) => c.url === '/api/tasks/commands' && c.method === 'POST' && c.body?.type === 'task.move' && c.body?.targetColumnKey === 'review' && c.body?.itemId === 'task-1')).toBe(true);
    });
  });

  it('编辑属性的截止日期使用 DatePicker 选择并 PATCH 保存', async () => {
    const mock = makeDetailFetcher();
    render(
      <>
        <Toaster />
        <TaskDetailPage taskId="task-1" fetcher={mock.fetcher} />
      </>,
    );
    await screen.findByTestId('task-detail-page');
    fireEvent.click(screen.getByRole('button', { name: '编辑属性' }));

    const trigger = document.getElementById('task-detail-due-date') as HTMLElement;
    expect(trigger?.getAttribute('data-slot')).toBe('datepicker-trigger');
    fireEvent.click(trigger);
    await screen.findAllByRole('gridcell');
    const cells = document.querySelectorAll('[data-slot="calendar-surface"] .pactor-cal-day:not([data-outside])');
    const chosen = cells[4] as HTMLElement;
    const iso = chosen.getAttribute('data-date')!;
    fireEvent.click(chosen);

    fireEvent.click(screen.getByRole('button', { name: '保存属性' }));
    await waitFor(() => {
      expect(mock.calls.some((c) => c.url === '/api/v1/tasks/task-1' && c.method === 'PATCH' && c.body?.dueDate === iso)).toBe(true);
    });
  });

  it('加载失败使用 Message 全局错误提示', async () => {
    const failingFetcher = vi.fn(async () => ({ ok: false, status: 404, json: async () => ({ error: 'not_found' }) }) as unknown as Response);
    const view = render(
      <>
        <Toaster />
        <TaskDetailPage taskId="missing-task" fetcher={failingFetcher} />
      </>,
    );
    await waitFor(() => {
      expect(document.body.querySelector('[data-slot="toast"][data-type="error"]')).toBeTruthy();
    });
    expect(view.container.querySelector('[role="alert"]')).toBeNull();
  });
});
