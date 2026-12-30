// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { TaskRunsPanel } from '../src/frontend/components/TaskRunsPanel';

interface MockProfile {
  id: string;
  principalId: string;
  displayName: string;
  adapter: string;
  controlCaps: { pause: boolean; resume: boolean; cancel: boolean };
  enabled: boolean;
  online: boolean;
  activeRunCount: number;
  version: number;
}

interface MockRun {
  id: string;
  taskId: string;
  agentProfileId: string;
  botName?: string;
  status: string;
  attempt: number;
  maxAttempts: number;
  version: number;
  progress?: number | null;
  lastMessage?: string;
  hasLease: boolean;
  leaseValid: boolean;
}

afterEach(() => { cleanup(); toastManager.close(); });

function makeStatefulFetcher(opts?: { initialProfiles?: MockProfile[]; initialRuns?: MockRun[]; initialReviews?: Array<{ id: string; runId: string; status: string; version?: number }> }) {
  const reviews = opts?.initialReviews ? [...opts.initialReviews] : [];
  const profiles: MockProfile[] = opts?.initialProfiles ? [...opts.initialProfiles] : [];
  const runs: MockRun[] = opts?.initialRuns ? [...opts.initialRuns] : [];
  const eventsByRun: Record<string, Array<Record<string, unknown>>> = {};
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  let taskBusinessStatus = 'todo';
  let seq = 1;
  const botTokens: Array<Record<string, unknown>> = [];

  const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    const tokMatch = url.match(/\/api\/v1\/agent-profiles\/([^/]+)\/tokens$/);
    if (tokMatch && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ tokens: botTokens.filter((t) => t.agentProfileId === tokMatch[1]).map((t) => ({ ...t })) }) } as Response;
    }
    if (tokMatch && method === 'POST') {
      const secret = `celbot_secret_plain_${seq}`;
      const tok = {
        id: `tok-${seq++}`, agentProfileId: tokMatch[1], name: String(body?.name ?? '凭证'),
        tokenPrefix: secret.slice(0, 12), scopes: body?.scopes ?? ['run.claim', 'run.heartbeat', 'run.events', 'run.report'],
        status: 'active', expiresAt: null, createdAt: new Date().toISOString(),
      };
      botTokens.push(tok);
      return { ok: true, status: 201, json: async () => ({ token: { ...tok }, secret }) } as Response;
    }
    if (method === 'DELETE' && url.startsWith('/api/v1/bot-tokens/')) {
      const tid = url.split('/').pop();
      const tok = botTokens.find((t) => t.id === tid)!;
      tok.status = 'revoked';
      return { ok: true, status: 200, json: async () => ({ token: { ...tok } }) } as Response;
    }
    if (method === 'GET' && url.endsWith('/agent-profiles')) {
      return { ok: true, status: 200, json: async () => ({ profiles }) } as Response;
    }
    if (method === 'POST' && url.endsWith('/agent-profiles')) {
      const profile: MockProfile = {
        id: `ap-${seq++}`,
        principalId: `bot-${seq}`,
        displayName: String(body?.name ?? 'Bot'),
        adapter: 'external-pull',
        controlCaps: { pause: true, resume: true, cancel: true, ...(body?.controlCaps as object ?? {}) },
        enabled: true,
        online: false,
        activeRunCount: 0,
        version: 1,
      };
      profiles.push(profile);
      return { ok: true, status: 201, json: async () => ({ profile }) } as Response;
    }
    if (method === 'GET' && url.endsWith('/reviews')) {
      return { ok: true, status: 200, json: async () => ({ reviews: reviews.map((r) => ({ ...r })) }) } as Response;
    }
    if (method === 'GET' && url.endsWith('/runs')) {
      return { ok: true, status: 200, json: async () => ({ runs, activeRun: runs.find((r) => !['succeeded', 'failed', 'canceled', 'lost'].includes(r.status)) ?? null }) } as Response;
    }
    if (method === 'POST' && url.endsWith('/agent/runs/claim')) {
      const target = runs.find((r) => r.status === 'queued' && r.agentProfileId === body?.profileId);
      if (target) {
        target.status = 'running';
        target.hasLease = true;
        target.leaseValid = true;
        target.version += 1;
        return { ok: true, status: 200, json: async () => ({ ok: true, claimed: true, taskClaimResult: { taskId: target.taskId, runId: target.id, attempt: target.attempt, leaseToken: 'lease-cn' } }) } as Response;
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, claimed: false, taskClaimResult: null }) } as Response;
    }
    if (method === 'POST' && url.endsWith('/runs')) {
      const profile = profiles.find((p) => p.id === body?.profileId)!;
      const run: MockRun = {
        id: `run-${seq++}`, taskId: 't-1', agentProfileId: profile.id, botName: profile.displayName,
        status: 'queued', attempt: 1, maxAttempts: 3, version: 1, hasLease: false, leaseValid: false, progress: null, lastMessage: '',
      };
      runs.unshift(run);
      eventsByRun[run.id] = [];
      return { ok: true, status: 201, json: async () => ({ run }) } as Response;
    }
    const runMatch = url.match(/\/api\/v1\/runs\/([^/]+)(?:\/(claim|heartbeat|events|report|control))?$/);
    if (runMatch) {
      const run = runs.find((r) => r.id === runMatch[1])!;
      const action = runMatch[2];
      if (method === 'GET' && !action) {
        return { ok: true, status: 200, json: async () => ({ run, events: eventsByRun[run.id] ?? [] }) } as Response;
      }
      if (action === 'claim') {
        run.status = 'running';
        run.version += 1;
        run.hasLease = true;
        run.leaseValid = true;
        return { ok: true, status: 200, json: async () => ({ ok: true, run, leaseToken: `lease-${run.id}` }) } as Response;
      }
      if (action === 'heartbeat') {
        run.progress = Number(body?.progress ?? 0);
        run.version += 1;
        return { ok: true, status: 200, json: async () => ({ ok: true, stale: false, run }) } as Response;
      }
      if (action === 'events') {
        const list = (body?.events as Array<Record<string, unknown>>) ?? [];
        for (const ev of list) {
          eventsByRun[run.id] = eventsByRun[run.id] ?? [];
          eventsByRun[run.id].push({ id: `ev-${seq++}`, runId: run.id, attempt: run.attempt, eventId: ev.eventId, type: ev.type, message: ev.message ?? '', payload: ev.payload ?? {}, isStale: false, createdAt: new Date().toISOString() });
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, stale: false, inserted: list.length, duplicates: 0, run }) } as Response;
      }
      if (action === 'report') {
        run.status = String(body?.status);
        if (body?.artifact && body?.submitForReview !== false) {
          reviews.unshift({ id: `rev-${seq++}`, runId: run.id, status: 'pending', version: 1 });
        }
        run.lastMessage = String(body?.message ?? '');
        run.version += 1;
        run.hasLease = false;
        run.leaseValid = false;
        return { ok: true, status: 200, json: async () => ({ ok: true, stale: false, run }) } as Response;
      }
      if (action === 'control') {
        const cmd = String(body?.action);
        if (cmd === 'pause' && !body?.forceSupported) {
          return {
            ok: true, status: 200,
            json: async () => ({
              action: 'pause', applied: false, requested: true,
              message: 'adapter 不支持强制暂停，已发送暂停请求并明确状态', run,
            }),
          } as Response;
        }
        if (cmd === 'pause') run.status = 'paused';
        else if (cmd === 'resume') run.status = 'running';
        else if (cmd === 'cancel' || cmd === 'takeover') { run.status = 'canceled'; run.hasLease = false; }
        else if (cmd === 'retry') { run.status = 'queued'; run.attempt += 1; }
        run.version += 1;
        return { ok: true, status: 200, json: async () => ({ action: cmd, applied: true, run }) } as Response;
      }
    }
    if (method === 'GET' && url === '/api/v1/tasks/t-1') {
      return { ok: true, status: 200, json: async () => ({ task: { id: 't-1', projectId: 'proj-default', statusCategory: taskBusinessStatus } }) } as Response;
    }
    throw new Error(`Unexpected fetch: ${method} ${url}`);
  };

  return { fetcher, calls, runs, profiles, reviews, getTaskStatus: () => taskBusinessStatus, seedEvents: (runId: string, evs: Array<Record<string, unknown>>) => { eventsByRun[runId] = evs; } };
}

describe('TaskRunsPanel', () => {
  it('一键注册 Bot 到项目 → 创建排队 Run → 模拟执行一次完成且任务业务状态不变', async () => {
    const mock = makeStatefulFetcher();
    render(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock.fetcher} /></>);

    await waitFor(() => expect(screen.getByLabelText('新Bot名称')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '注册 Bot 到当前项目' }));
    await waitFor(() => expect(screen.getByText('Bot 已注册并加入项目')).toBeTruthy());

    const profileCall = mock.calls.find((c) => c.url.endsWith('/agent-profiles') && c.method === 'POST');
    expect(profileCall?.body?.projectIds).toEqual(['proj-default']);

    fireEvent.click(screen.getByRole('button', { name: '创建排队执行' }));
    await waitFor(() => expect(screen.getByText('排队中')).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '模拟执行一次' }));
    await waitFor(() => expect(screen.getByText('模拟执行完成（任务业务状态不变，请审核交付）')).toBeTruthy());

    const actionUrls = mock.calls.map((c) => c.url).filter((u) => /\/(claim|heartbeat|events|report)$/.test(u));
    expect(actionUrls).toHaveLength(4);
    expect(actionUrls[0]).toMatch(/\/claim$/);
    expect(actionUrls[1]).toMatch(/\/heartbeat$/);
    expect(actionUrls[2]).toMatch(/\/events$/);
    expect(actionUrls[3]).toMatch(/\/report$/);

    const reportCall = mock.calls.find((c) => c.url.endsWith('/report'));
    expect(reportCall?.body?.leaseToken).toBeTruthy();
    expect(reportCall?.body?.status).toBe('succeeded');
    expect(screen.getByText('执行成功')).toBeTruthy();
    expect(mock.getTaskStatus()).toBe('todo');
  });

  it('adapter 不支持暂停时展示后端说明且保持运行中；查看事件展示晚到标记；重试受 attempt 上限控制', async () => {
    const profile: MockProfile = {
      id: 'ap-1', principalId: 'bot-1', displayName: 'Bot A', adapter: 'external-pull',
      controlCaps: { pause: false, resume: true, cancel: true }, enabled: true, online: true, activeRunCount: 2, version: 1,
    };
    const runningRun: MockRun = {
      id: 'run-run', taskId: 't-1', agentProfileId: 'ap-1', botName: 'Bot A', status: 'running',
      attempt: 1, maxAttempts: 3, version: 4, hasLease: true, leaseValid: true, progress: 30, lastMessage: '',
    };
    const failedRun: MockRun = {
      id: 'run-fail', taskId: 't-1', agentProfileId: 'ap-1', botName: 'Bot A', status: 'failed',
      attempt: 1, maxAttempts: 2, version: 3, hasLease: false, leaseValid: false, lastMessage: '失败一次',
    };
    const maxedRun: MockRun = {
      id: 'run-max', taskId: 't-1', agentProfileId: 'ap-1', botName: 'Bot A', status: 'lost',
      attempt: 2, maxAttempts: 2, version: 5, hasLease: false, leaseValid: false, lastMessage: '失联',
    };
    const mock = makeStatefulFetcher({ initialProfiles: [profile], initialRuns: [runningRun, failedRun, maxedRun] });
    mock.seedEvents('run-run', [
      { id: 'ev-ok', runId: 'run-run', attempt: 1, eventId: 'e1', type: 'log', message: '正常日志', payload: {}, isStale: false, createdAt: '2026-12-29T00:00:00Z' },
      { id: 'ev-stale', runId: 'run-run', attempt: 1, eventId: 'e2', type: 'late_result', message: '旧执行晚到结果', payload: {}, isStale: true, createdAt: '2026-12-29T00:01:00Z' },
    ]);

    const { container } = render(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock.fetcher} /></>);
    await waitFor(() => expect(screen.getAllByText('运行中').length).toBeGreaterThan(0));

    fireEvent.click(screen.getByRole('button', { name: '暂停' }));
    await waitFor(() => expect(screen.getByText('adapter 不支持强制暂停，已发送暂停请求并明确状态')).toBeTruthy());
    expect(screen.getByText('运行中')).toBeTruthy();

    const runningCard = container.querySelector('[data-run-id="run-run"]') as HTMLElement;
    fireEvent.click(within(runningCard).getByRole('button', { name: '查看事件' }));
    await waitFor(() => expect(within(runningCard).getByText('晚到结果·未生效')).toBeTruthy());
    expect(within(runningCard).getByText('正常日志')).toBeTruthy();

    const failCard = container.querySelector('[data-run-id="run-fail"]') as HTMLElement;
    fireEvent.click(within(failCard).getByRole('button', { name: '重试' }));
    await waitFor(() => expect(within(failCard).getByText(/2\/2/)).toBeTruthy());

    const maxCard = container.querySelector('[data-run-id="run-max"]') as HTMLElement;
    expect(within(maxCard).queryByRole('button', { name: '重试' })).toBeNull();
  });

  it('模拟交付并送审生成关联审核单并显示待审核标签；审核退回的 succeeded Run 显示审核退回与重试', async () => {
    const profile: MockProfile = {
      id: 'ap-b', principalId: 'bot-b', displayName: '交付 Bot', adapter: 'external-pull',
      controlCaps: { pause: true, resume: true, cancel: true }, enabled: true, online: false, activeRunCount: 0, version: 1,
    };
    const queued: MockRun = {
      id: 'run-q', taskId: 't-1', agentProfileId: 'ap-b', botName: '交付 Bot', status: 'queued',
      attempt: 1, maxAttempts: 3, version: 1, hasLease: false, leaseValid: false, lastMessage: '',
    };
    const mock = makeStatefulFetcher({ initialProfiles: [profile], initialRuns: [queued] });
    const onTaskChanged = vi.fn();
    const { container, unmount, rerender } = render(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock.fetcher} onTaskChanged={onTaskChanged} refreshToken={0} /></>);

    await waitFor(() => expect(screen.getByRole('button', { name: '模拟交付并送审' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '模拟交付并送审' }));
    await waitFor(() => expect(screen.getByText('交付已提交并送审，请审核验收')).toBeTruthy());

    const reportCall = mock.calls.find((c) => c.url.endsWith('/report'));
    expect(reportCall?.body?.submitForReview).toBe(true);
    expect((reportCall?.body?.artifact as Record<string, unknown>)?.title).toBeTruthy();
    const qCard = container.querySelector('[data-run-id="run-q"]') as HTMLElement;
    expect(within(qCard).getByText('待审核')).toBeTruthy();
    expect(onTaskChanged).toHaveBeenCalled();
    // 外部 refreshToken 变化（如审核面板完成审核）时重新拉取 runs/reviews 且不清空已展开内容
    mock.reviews[0]!.status = 'approved';
    rerender(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock.fetcher} onTaskChanged={onTaskChanged} refreshToken={1} /></>);
    await waitFor(() => expect(within(container.querySelector('[data-run-id="run-q"]') as HTMLElement).getByText('审核通过')).toBeTruthy());
    unmount();

    // 审核退回场景：succeeded Run 关联 changes_requested 审核单 -> 显示重试；approved 则不显示
    const succeededRun: MockRun = {
      id: 'run-s', taskId: 't-1', agentProfileId: 'ap-b', botName: '交付 Bot', status: 'succeeded',
      attempt: 1, maxAttempts: 3, version: 5, hasLease: false, leaseValid: false, lastMessage: '已提交',
    };
    const approvedRun: MockRun = { ...succeededRun, id: 'run-a', attempt: 1, lastMessage: '已通过' };
    const mock2 = makeStatefulFetcher({
      initialProfiles: [profile],
      initialRuns: [succeededRun, approvedRun],
      initialReviews: [
        { id: 'rev-s', runId: 'run-s', status: 'changes_requested', version: 2 },
        { id: 'rev-a', runId: 'run-a', status: 'approved', version: 2 },
      ],
    });
    const view2 = render(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock2.fetcher} /></>);
    await waitFor(() => expect(within(view2.container.querySelector('[data-run-id="run-s"]') as HTMLElement).getByText('审核退回')).toBeTruthy());
    const sCard = view2.container.querySelector('[data-run-id="run-s"]') as HTMLElement;
    const aCard = view2.container.querySelector('[data-run-id="run-a"]') as HTMLElement;
    expect(within(sCard).getByRole('button', { name: '重试' })).toBeTruthy();
    expect(within(aCard).queryByRole('button', { name: '重试' })).toBeNull();

    fireEvent.click(within(sCard).getByRole('button', { name: '重试' }));
    await waitFor(() => expect(within(sCard).getByText(/attempt 2\/3/)).toBeTruthy());
  });

  it('waiting_input 与 waiting_approval 状态显示恢复执行按钮并调用 resume 回到运行中', async () => {
    const profile: MockProfile = {
      id: 'ap-w', principalId: 'bot-w', displayName: '等待 Bot', adapter: 'external-pull',
      controlCaps: { pause: true, resume: true, cancel: true }, enabled: true, online: false, activeRunCount: 1, version: 1,
    };
    const wRun: MockRun = {
      id: 'run-w', taskId: 't-1', agentProfileId: 'ap-w', botName: '等待 Bot', status: 'waiting_input',
      attempt: 1, maxAttempts: 3, version: 3, hasLease: true, leaseValid: true, lastMessage: '请补充信息',
    };
    const mock = makeStatefulFetcher({ initialProfiles: [profile], initialRuns: [wRun] });
    const { container } = render(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock.fetcher} /></>);
    const card = await waitFor(() => {
      const el = container.querySelector('[data-run-id="run-w"]') as HTMLElement;
      expect(el).toBeTruthy();
      expect(within(el).getByText('等待输入')).toBeTruthy();
      return el;
    });
    fireEvent.click(within(card).getByRole('button', { name: '恢复执行' }));
    await waitFor(() => expect(within(card).getByText('运行中')).toBeTruthy());
    const ctlCall = mock.calls.find((c) => c.url.includes('/control'));
    expect(ctlCall?.body).toMatchObject({ action: 'resume', expectedVersion: 3 });
  });

  it('凭证管理折叠区支持按 scope 签发 Token（明文仅展示一次）与吊销', async () => {
    const profile: MockProfile = {
      id: 'ap-tok', principalId: 'bot-tok', displayName: '凭证 Bot', adapter: 'external-pull',
      controlCaps: { pause: true, resume: true, cancel: true }, enabled: true, online: false, activeRunCount: 0, version: 1,
    };
    const mock = makeStatefulFetcher({ initialProfiles: [profile], initialRuns: [] });
    const { container } = render(<><Toaster /><TaskRunsPanel taskId="t-1" projectId="proj-default" fetcher={mock.fetcher} /></>);

    await waitFor(() => expect(screen.getByRole('button', { name: '管理 Bot 执行凭证' })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: '管理 Bot 执行凭证' }));

    const cbEvents = await screen.findByRole('checkbox', { name: 'run.events' });
    fireEvent.click(cbEvents); // 取消勾选 run.events

    fireEvent.click(screen.getByRole('button', { name: '签发 Token' }));
    await waitFor(() => expect(container.querySelector('[data-testid="issued-bot-secret"]')).toBeTruthy());

    const postCall = mock.calls.find((c) => c.url.includes('/tokens') && c.method === 'POST');
    expect(postCall?.body?.scopes).toEqual(['run.claim', 'run.heartbeat', 'run.report']);
    expect(container.querySelector('[data-testid="issued-bot-secret"]')!.textContent).toMatch(/^celbot_/);
    expect(screen.getByText(/明文仅此一次展示/)).toBeTruthy();

    const tokenId = container.querySelector('[data-token-id]')!.getAttribute('data-token-id')!;
    const row = container.querySelector(`[data-token-id="${tokenId}"]`) as HTMLElement;
    fireEvent.click(within(row).getAllByRole('button', { name: '吊销' }).find((el) => el.tagName === 'BUTTON')!);
    const pcBox = (document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement)?.closest('[data-slot="popover-content"]') as HTMLElement;
    expect(pcBox).toBeTruthy();
    fireEvent.click(within(pcBox).getByRole('button', { name: '吊销' }));
    await waitFor(() => expect(within(row).getByText('已吊销')).toBeTruthy());
    expect(mock.calls.some((c) => c.method === 'DELETE' && c.url.includes(tokenId))).toBe(true);
  });

  it('点击「拉取领取下一个 Run」原子领取排队 Run 并在无队列时提示', async () => {
    const profile: MockProfile = {
      id: 'ap-cn', principalId: 'bot-cn', displayName: '领活 Bot', adapter: 'external-pull',
      controlCaps: { pause: true, resume: true, cancel: true }, enabled: true, online: false, activeRunCount: 0, version: 1,
    };
    const qRun: MockRun = {
      id: 'run-cn', taskId: 't-1', agentProfileId: 'ap-cn', botName: '领活 Bot', status: 'queued',
      attempt: 1, maxAttempts: 3, version: 1, hasLease: false, leaseValid: false, lastMessage: '',
    };
    const mock = makeStatefulFetcher({ initialProfiles: [profile], initialRuns: [qRun] });
    const { container } = render(<><Toaster /><TaskRunsPanel taskId="t-1" fetcher={mock.fetcher} /></>);
    await waitFor(() => expect(screen.getByRole('button', { name: '拉取领取下一个 Run' })).toBeTruthy());

    fireEvent.click(screen.getByRole('button', { name: '拉取领取下一个 Run' }));
    await waitFor(() => expect(screen.getByText('已拉取领取下一个 Run（进入运行中）')).toBeTruthy());
    const card = container.querySelector('[data-run-id="run-cn"]') as HTMLElement;
    expect(within(card).getByText('运行中')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '拉取领取下一个 Run' }));
    await waitFor(() => expect(screen.getByText('当前没有可领取的排队 Run')).toBeTruthy());
  });
});
