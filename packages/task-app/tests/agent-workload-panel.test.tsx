// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AgentWorkloadPanel } from '../src/frontend/components/AgentWorkloadPanel';
import { TaskBoardView } from '../src/frontend/components/TaskBoardView';

afterEach(cleanup);

const STATUS_TEXT: Record<string, string> = {
  running: '运行中', waiting_input: '等待输入', lost: '已失联', succeeded: '执行成功', canceled: '已取消',
};

function makeWorkloadFetcher() {
  const runs = [
    { id: 'run-r1', agentProfileId: 'ap-1', botName: 'Bot A', taskId: 't-1', taskTitle: '任务运行中A', status: 'running', attempt: 1, maxAttempts: 3, version: 3, progress: 40, lastMessage: '正在编译', hasLease: true, leaseValid: true },
    { id: 'run-w1', agentProfileId: 'ap-2', botName: 'Bot B', taskId: 't-2', taskTitle: '等待参数B', status: 'waiting_input', attempt: 1, maxAttempts: 3, version: 2, progress: null, lastMessage: '等参数', hasLease: true, leaseValid: true },
    { id: 'run-l1', agentProfileId: 'ap-3', botName: 'Bot C', taskId: 't-3', taskTitle: '失联任务C', status: 'lost', attempt: 1, maxAttempts: 3, version: 5, progress: 10, lastMessage: '租约过期', hasLease: false, leaseValid: false },
    { id: 'run-s1', agentProfileId: 'ap-1', botName: 'Bot A', taskId: 't-4', taskTitle: '已完成D', status: 'succeeded', attempt: 1, maxAttempts: 3, version: 4, progress: 100, lastMessage: '完成', hasLease: false, leaseValid: false },
  ];
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  const fetcher = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });
    if (method === 'GET' && url.startsWith('/api/v1/runs')) {
      return {
        ok: true, status: 200,
        json: async () => ({
          runs,
          summary: { runningCount: 1, queuedCount: 0, waitingCount: 1, lostCount: 1, failedCount: 0, activeCount: 2, onlineBots: 1, enabledBots: 2, totalBots: 2 },
          botLoad: [
            { profileId: 'ap-1', principalId: 'bot-a', displayName: 'Bot A', adapter: 'external-pull', online: true, enabled: true, queuedCount: 0, runningCount: 1, waitingCount: 0, activeCount: 1 },
            { profileId: 'ap-2', principalId: 'bot-b', displayName: 'Bot B', adapter: 'external-pull', online: false, enabled: true, queuedCount: 0, runningCount: 0, waitingCount: 1, activeCount: 1 },
          ],
        }),
      } as Response;
    }
    if (method === 'POST' && url.includes('/control')) {
      const r = runs.find((x) => url.startsWith(`/api/v1/runs/${x.id}/control`))!;
      if (body?.action === 'takeover') {
        r.status = 'canceled';
        r.version += 1;
        r.hasLease = false;
      }
      return { ok: true, status: 200, json: async () => ({ action: body?.action, applied: true, run: r }) } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls, runs };
}

function clickSegment(container: HTMLElement, value: string) {
  const el = container.querySelector(`[data-testid="agent-workload-segmented"] [data-value="${value}"]`) as HTMLElement | null;
  if (!el) throw new Error(`segment ${value} not found`);
  fireEvent.click(el);
}

describe('AgentWorkloadPanel', () => {
  it('展示负载指标、按状态过滤 Run、Bot 负载、接管与跳转任务详情', async () => {
    const mock = makeWorkloadFetcher();
    const onOpenTask = vi.fn();
    const { container } = render(<AgentWorkloadPanel fetcher={mock.fetcher} onOpenTask={onOpenTask} />);

    await waitFor(() => expect(container.querySelector('[data-metric="runningCount"]')).toBeTruthy());
    expect(container.querySelector('[data-metric="runningCount"]')!.textContent).toContain('1');
    expect(container.querySelector('[data-metric="waitingCount"]')!.textContent).toContain('1');
    expect(container.querySelector('[data-metric="lostCount"]')!.textContent).toContain('1');
    expect(container.querySelector('[data-metric="onlineBots"]')!.textContent).toContain('1/2');

    // 默认活跃执行：显示 r1 和 w1，不显示 lost 与 succeeded
    expect(container.querySelector('[data-workload-run="run-r1"]')).toBeTruthy();
    expect(container.querySelector('[data-workload-run="run-w1"]')).toBeTruthy();
    expect(container.querySelector('[data-workload-run="run-l1"]')).toBeNull();
    expect(container.querySelector('[data-workload-run="run-s1"]')).toBeNull();

    // Bot 负载展示
    expect(container.querySelector('[data-bot-load="ap-1"]')!.textContent).toContain('Bot A');
    expect(container.querySelector('[data-bot-load="ap-2"]')!.textContent).toContain('等待 1');

    // 切异常分类
    clickSegment(container, 'exception');
    expect(container.querySelector('[data-workload-run="run-l1"]')).toBeTruthy();
    expect(container.querySelector('[data-workload-run="run-r1"]')).toBeNull();
    expect(container.querySelector('[data-workload-run="run-l1"]')!.textContent).toContain('已失联');

    // 切回全部记录，点任务标题跳转
    clickSegment(container, 'all');
    const r1Card = container.querySelector('[data-workload-run="run-r1"]') as HTMLElement;
    fireEvent.click(Array.from(r1Card.querySelectorAll('button')).find((b) => b.textContent === '任务运行中A')!);
    expect(onOpenTask).toHaveBeenCalledWith('t-1');

    // 点接管并确认调用 control 且从活跃列表消失
    const takeBtn = Array.from(r1Card.querySelectorAll('button')).find((b) => b.textContent === '接管')!;
    fireEvent.click(takeBtn);
    await waitFor(() => expect(mock.calls.some((c) => c.method === 'POST' && c.url.includes('run-r1/control'))).toBe(true));
    expect(mock.calls.find((c) => c.method === 'POST')?.body).toMatchObject({ action: 'takeover', expectedVersion: 3 });
    clickSegment(container, 'active');
    await waitFor(() => expect(container.querySelector('[data-workload-run="run-r1"]')).toBeNull());
  });
});

describe('TaskBoardView 的 Agent 正在执行入口', () => {
  it('点击顶部「Agent 正在执行」切换到负载视图，点任务标题可回到任务详情', async () => {
    const workload = makeWorkloadFetcher();
    const fetcher = vi.fn(async (url: string, init?: RequestInit): Promise<Response> => {
      if (url.startsWith('/api/v1/runs')) return workload.fetcher(url, init);
      const method = init?.method ?? 'GET';
      if (method === 'GET' && (url.includes('/fields') || url.includes('/labels') || url.includes('/members') || url.includes('/entries'))) {
        return { ok: true, status: 200, json: async () => ({ fields: [], labels: [], members: [], entries: [] }) } as Response;
      }
      if (method === 'GET' && (url.endsWith('/children') || url.endsWith('/relations'))) {
        return { ok: true, status: 200, json: async () => ({ items: [], summary: { totalCount: 0, doneCount: 0, completionRate: null }, dependencies: [], dependents: [], related: [], unmetDependencyCount: 0, dependencyBlocked: false, hasHiddenDependencies: false }) } as Response;
      }
      if (method === 'GET' && url.endsWith('/runs')) {
        return { ok: true, status: 200, json: async () => ({ runs: [], activeRun: null }) } as Response;
      }
      if (method === 'GET' && (url.endsWith('/reviews') || url.endsWith('/artifacts'))) {
        return { ok: true, status: 200, json: async () => ({ reviews: [], artifacts: [] }) } as Response;
      }
      if (method === 'GET' && url.includes('/comments')) {
        return { ok: true, status: 200, json: async () => ({ comments: [], watchers: [], isWatching: false }) } as Response;
      }
      if (method === 'GET' && url.startsWith('/api/v1/tasks/')) {
        return { ok: true, status: 200, json: async () => ({ task: { id: url.split('/').pop(), title: '任务运行中A', version: 1, projectId: 'proj-default', statusId: 'todo', statusCategory: 'todo', priority: 'normal' } }) } as Response;
      }
      if (method === 'GET') {
        return { ok: true, status: 200, json: async () => ({ rows: [], rowCount: 0, summary: { total: 0, completed: 0, completionRate: 0, segments: {} } }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({}) } as Response;
    });

    render(<TaskBoardView fetcher={fetcher} />);
    const tabBtn = await screen.findByRole('button', { name: 'Agent 正在执行' });
    fireEvent.click(tabBtn);

    await waitFor(() => expect(fetcher.mock.calls.some((c) => String(c[0]).startsWith('/api/v1/runs?view='))).toBe(true));
    await waitFor(() => expect(screen.getByText('任务运行中A')).toBeTruthy());
    // 点击卡片上的任务标题 link 跳回详情
    fireEvent.click(screen.getByRole('button', { name: '任务运行中A' }));
    await waitFor(() => expect(screen.getByTestId('task-board-view')).toBeTruthy());
    await waitFor(() => expect(fetcher.mock.calls.some((c) => String(c[0]) === '/api/v1/tasks/t-1')).toBe(true));
    expect(STATUS_TEXT.running).toBe('运行中');
  });
});
