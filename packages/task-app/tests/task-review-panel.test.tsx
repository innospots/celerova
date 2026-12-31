// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { TaskReviewPanel } from '../src/frontend/components/TaskReviewPanel';

interface Call { url: string; method: string; body?: Record<string, unknown> }

function makeReviewFetcher(opts?: { failFirstRejectForNote?: boolean }) {
  const calls: Call[] = [];
  const artifacts: Array<Record<string, unknown>> = [];
  const reviews: Array<Record<string, unknown>> = [];
  let failRejectOnce = opts?.failFirstRejectForNote !== false;

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url === '/api/v1/members') {
      return { ok: true, status: 200, json: async () => ({ members: [{ id: 'u-rev', name: '王审核' }, { id: 'u-1', name: '提交人' }] }) } as Response;
    }
    if (url.endsWith('/artifacts') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ artifacts, latestVersion: artifacts[0]?.artifactVersion ?? 0 }) } as Response;
    }
    if (url.endsWith('/artifacts') && method === 'POST') {
      const art = {
        id: `art-${artifacts.length + 1}`, taskId: 't-1', artifactVersion: artifacts.length + 1,
        title: String(body?.title || '默认交付'), summary: String(body?.summary ?? ''), links: (body?.links as string[]) ?? [],
        runId: null, submittedBy: 'u-1', createdAt: '2026-12-29T01:00:00Z',
      };
      artifacts.unshift(art);
      const submitAlso = body?.submitForReview === true;
      let rev = null;
      if (submitAlso) {
        rev = {
          id: `rev-${reviews.length + 1}`, taskId: 't-1', artifactId: art.id, artifactVersion: art.artifactVersion,
          criteria: body?.criteria ?? '', reviewerId: body?.reviewerId ?? null, status: 'pending', decision: null,
          reviewNote: '', createdBy: 'u-1', version: 1, reviewerName: '王审核',
          artifact: art,
        };
        reviews.unshift(rev);
      }
      return { ok: true, status: 201, json: async () => ({ artifact: art, review: rev }) } as Response;
    }
    if (url.endsWith('/reviews') && method === 'POST') {
      const latest = artifacts[0]!;
      const rev = {
        id: `rev-${reviews.length + 1}`, taskId: 't-1', artifactId: latest.id, artifactVersion: latest.artifactVersion,
        criteria: body?.criteria ?? '', reviewerId: body?.reviewerId ?? null, status: 'pending', decision: null,
        reviewNote: '', createdBy: 'u-1', version: 1, reviewerName: '王审核', artifact: latest,
      };
      reviews.unshift(rev);
      return { ok: true, status: 201, json: async () => ({ review: rev }) } as Response;
    }
    if (url.endsWith('/reviews') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ reviews }) } as Response;
    }
    if (url.includes('/reviews/') && method === 'PATCH') {
      const rid = url.split('/').pop()!;
      const idx = reviews.findIndex((r) => r.id === rid);
      if (body?.decision === 'changes_requested' && !body?.reviewNote) {
        return { ok: false, status: 400, json: async () => ({ error: 'validation_error', reason: 'review_note_required' }) } as Response;
      }
      if (failRejectOnce && body?.decision === 'changes_requested') {
        // 第一次由真实原因（缺意见）失败分支已拦截，此处只兜底
      }
      const statusMap: Record<string, string> = { approved: 'approved', changes_requested: 'changes_requested', withdrawn: 'withdrawn' };
      reviews[idx] = {
        ...reviews[idx]!, status: statusMap[String(body?.decision)], decision: body?.decision === 'withdrawn' ? null : body?.decision,
        reviewNote: String(body?.reviewNote ?? ''), version: Number(reviews[idx]!.version) + 1,
      };
      void failRejectOnce;
      return { ok: true, status: 200, json: async () => ({ review: reviews[idx] }) } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => {
  cleanup();
  toastManager.close();
});

async function chooseReviewerOption(trigger: HTMLElement, label: string) {
  fireEvent.click(trigger);
  await waitFor(() => {
    expect(Array.from(document.querySelectorAll('[role="option"]')).some((o) => o.textContent?.trim() === label)).toBe(true);
  });
  const opt = Array.from(document.querySelectorAll('[role="option"]')).find((o) => o.textContent?.trim() === label) as HTMLElement;
  fireEvent.pointerDown(opt, { button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(opt, { button: 0, pointerType: 'mouse' });
  fireEvent.click(opt, { button: 0 });
}

describe('TaskReviewPanel 交付与审核面板', () => {
  it('提交交付并同时提审、审核通过按钮与回调、展示锁定版本', async () => {
    const { fetcher, calls } = makeReviewFetcher();
    const onTaskChanged = vi.fn();
    render(<><Toaster /><TaskReviewPanel taskId="t-1" fetcher={fetcher} onTaskChanged={onTaskChanged} /></>);

    await screen.findByTestId('task-review-panel');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/reviews'))).toBe(true));

    fireEvent.change(screen.getByLabelText('交付标题'), { target: { value: '联调交付包' } });
    fireEvent.change(screen.getByLabelText('交付说明'), { target: { value: '**支持灰度**' } });
    fireEvent.change(screen.getByLabelText('交付链接'), { target: { value: 'https://example.com/pr/1, https://example.com/doc' } });
    fireEvent.change(screen.getByLabelText('验收标准'), { target: { value: '测试覆盖' } });
    await chooseReviewerOption(screen.getByLabelText('审核人'), '王审核');
    fireEvent.click(screen.getByRole('checkbox', { name: '同时提交审核' }));
    fireEvent.click(screen.getByRole('button', { name: '提交交付版本' }));

    await screen.findByText('已提交交付并发起审核');
    const postArt = calls.find((c) => c.method === 'POST' && c.url.endsWith('/artifacts'));
    expect(postArt?.body).toMatchObject({
      title: '联调交付包', summary: '**支持灰度**', submitForReview: true, reviewerId: 'u-rev', criteria: '测试覆盖',
      links: ['https://example.com/pr/1', 'https://example.com/doc'],
    });
    expect(document.querySelectorAll('[data-artifact-id]')).toHaveLength(1);

    // Markdown 渲染 summary（strong 标签）
    await waitFor(() => expect(document.querySelector('[data-artifact-id] .pactor-markdown strong')?.textContent).toBe('支持灰度'));

    // 待审核单出现：不填意见直接通过 -> 通过可无需意见，改测通过后状态与 onTaskChanged
    const pendingBox = document.querySelector('[data-review-pending]') as HTMLElement;
    fireEvent.click(within(pendingBox).getByRole('button', { name: '通过审核' }));
    await screen.findByText('审核已通过');
    expect(screen.getByText('已通过')).toBeTruthy();
    expect(onTaskChanged).toHaveBeenCalled();
    expect(document.querySelector('[data-review-pending]')).toBeNull();
  });

  it('审核人使用下拉选择且表单 grid 轨道采用 minmax(0, 1fr)，避免成员较多时撑破容器宽度', async () => {
    const { fetcher } = makeReviewFetcher();
    render(<><Toaster /><TaskReviewPanel taskId="t-1" fetcher={fetcher} /></>);
    await screen.findByTestId('reviewer-select');

    expect(screen.queryByTestId('reviewer-segmented')).toBeNull();
    expect(screen.getByLabelText('审核人')).toBeTruthy();
    expect(screen.getByLabelText('审核人').textContent).toContain('项目成员审核');
    const panel = screen.getByTestId('task-review-panel');
    const formBox = screen.getByTestId('task-review-submit-form') as HTMLElement;
    expect(formBox.style.minWidth).toBe('0px');
    expect(formBox.style.gridTemplateColumns).toContain('minmax(0, 1fr)');
    expect((panel.querySelector('[data-testid="artifacts-list"]') as HTMLElement).style.gridTemplateColumns).toContain('minmax(0, 1fr)');
    expect((panel.querySelector('[data-testid="reviews-list"]') as HTMLElement).style.gridTemplateColumns).toContain('minmax(0, 1fr)');
  });

  it('单独发起审核、退回缺意见报错后填意见成功、撤回送审', async () => {
    const { fetcher, calls } = makeReviewFetcher();
    const onTaskChanged = vi.fn();
    const { container } = render(<><Toaster /><TaskReviewPanel taskId="t-1" fetcher={fetcher} onTaskChanged={onTaskChanged} /></>);
    await screen.findByTestId('task-review-panel');

    // 先仅提交交付（不勾选同时提审）
    fireEvent.change(screen.getByLabelText('交付说明'), { target: { value: '纯交付说明' } });
    fireEvent.click(screen.getByRole('button', { name: '提交交付版本' }));
    await screen.findByText('交付版本已提交');

    // 单独点“对最新交付发起审核”
    fireEvent.click(screen.getByRole('button', { name: '对最新交付发起审核' }));
    await screen.findByText('审核已提交');

    // 退回：第一次不带意见 -> Message error toast 展示 reason，且不渲染行内 alert
    const pendingBox1 = document.querySelector('[data-review-pending]') as HTMLElement;
    fireEvent.click(within(pendingBox1).getByRole('button', { name: '退回修改' }));
    await waitFor(() => {
      const errorToasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="error"]'));
      expect(errorToasts.some((el) => el.textContent?.includes('review_note_required'))).toBe(true);
    });
    expect(container.querySelector('[data-slot="message"]')).toBeTruthy();
    expect(container.querySelector('[role="alert"]')).toBeNull();

    fireEvent.change(within(pendingBox1).getByLabelText('审核意见'), { target: { value: '请补充验证截图' } });
    fireEvent.click(within(pendingBox1).getByRole('button', { name: '退回修改' }));
    await screen.findByText('已退回修改');
    const rejectCall = calls.find((c) => c.method === 'PATCH' && c.body?.decision === 'changes_requested' && c.body?.reviewNote === '请补充验证截图');
    expect(rejectCall).toBeTruthy();
    expect(onTaskChanged).toHaveBeenCalled();
    expect(screen.getByText('退回修改')).toBeTruthy();
  });
});
