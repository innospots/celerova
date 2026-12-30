// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { TaskCollaborationPanel } from '../src/frontend/components/TaskCollaborationPanel';

interface Item {
  id: string; taskId: string; parentCommentId: string | null; body: string; kind: string;
  createdBy: string; authorName: string; mentionPrincipalIds: string[];
  createdAt: string; updatedAt: string; editedAt: string | null; deleted: boolean; version: number;
  replies: Item[];
}

interface Call { url: string; method: string; body?: Record<string, unknown> }

function makePanelFetcher(opts?: { seedComments?: Item[]; wakeOnBody?: string }) {
  const calls: Call[] = [];
  let top: Item[] = opts?.seedComments ? [...opts.seedComments] : [];
  let watching = false;
  const watchers: Array<{ principalId: string; name: string; events: string[] }> = [];

  const buildTree = (): Item[] => {
    const byId = new Map<string, Item>();
    const roots: Item[] = [];
    for (const c of top) {
      const copy = { ...c, replies: [] as Item[] };
      byId.set(c.id, copy);
      if (c.parentCommentId === null) roots.push(copy);
    }
    for (const c of top) {
      if (c.parentCommentId !== null) byId.get(c.parentCommentId)?.replies.push(byId.get(c.id)!);
    }
    return roots;
  };

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url === '/api/v1/members') {
      return { ok: true, status: 200, json: async () => ({ members: [{ id: 'u-1', name: '管理员' }, { id: 'u-2', name: '小明' }] }) } as Response;
    }
    if (url.endsWith('/comments') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ comments: buildTree() }) } as Response;
    }
    if (url.endsWith('/comments') && method === 'POST') {
      const item: Item = {
        id: `cm-${top.length + 1}`, taskId: 't-1', parentCommentId: (body?.parentCommentId as string) ?? null,
        body: String(body?.body), kind: 'user', createdBy: 'u-1', authorName: '管理员',
        mentionPrincipalIds: [...String(body?.body).matchAll(/@([A-Za-z0-9_-]+)/g)].map((m) => m[1]), createdAt: '2026-12-29T01:00:00Z', updatedAt: '2026-12-29T01:00:00Z',
        editedAt: null, deleted: false, version: 1, replies: [],
      };
      top.push(item);
      const wokenRunId = opts?.wakeOnBody && item.body.includes(opts.wakeOnBody) ? 'run-waiting-1' : null;
      return { ok: true, status: 201, json: async () => ({ comment: item, wokenRunId }) } as Response;
    }
    if (url.includes('/comments/') && url.endsWith('/history') && method === 'GET') {
      const cid = url.split('/').slice(-2)[0]!;
      const cur = top.find((c) => c.id === cid)!;
      return { ok: true, status: 200, json: async () => ({ revisions: cur.body === '第三版' ? [{ body: '第一版正文 **重点** @u-2', revisionNo: 1, editedAt: 't', editedBy: 'u-1' }, { body: '第二版', revisionNo: 2, editedAt: 't', editedBy: 'u-1' }] : [], current: { body: cur.body, version: cur.version } }) } as Response;
    }
    if (url.includes('/comments/') && method === 'PATCH') {
      const cid = url.split('/').pop()!;
      const idx = top.findIndex((c) => c.id === cid);
      top[idx] = { ...top[idx]!, body: String(body?.body), version: top[idx]!.version + 1, editedAt: 't2' };
      return { ok: true, status: 200, json: async () => ({ comment: top[idx] }) } as Response;
    }
    if (url.includes('/comments/') && method === 'DELETE') {
      const cid = url.split('/').pop()!;
      const idx = top.findIndex((c) => c.id === cid);
      top[idx] = { ...top[idx]!, body: '', deleted: true, version: top[idx]!.version + 1 };
      return { ok: true, status: 200, json: async () => ({ ok: true, comment: top[idx] }) } as Response;
    }
    if (url.endsWith('/watchers') && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ watchers, isWatching: watching }) } as Response;
    }
    if (url.endsWith('/watch') && method === 'POST') {
      watching = true;
      if (!watchers.some((w) => w.principalId === 'u-1')) watchers.push({ principalId: 'u-1', name: '管理员', events: ['comment'] });
      return { ok: true, status: 200, json: async () => ({ ok: true, watching: true }) } as Response;
    }
    if (url.endsWith('/watch') && method === 'DELETE') {
      watching = false;
      watchers.length = 0;
      return { ok: true, status: 200, json: async () => ({ ok: true, watching: false }) } as Response;
    }
    if (url.endsWith('/activity') && method === 'GET') {
      return {
        ok: true, status: 200,
        json: async () => ({
          activities: [{ id: 'act-1', taskId: 't-1', kind: 'task.updated', actorId: 'u-1', createdAt: '2026-12-29T01:00:00Z', payload: { before: { token: '***' }, after: { token: '***', title: '新名' } } }],
          rowCount: 1,
        }),
      } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => { cleanup(); toastManager.close(); });

describe('TaskCollaborationPanel 评论/关注/活动面板', () => {
  it('发表评论带提及、回复（可取消）、编辑与历史查看、软删除占位并弹 Message 成功提示', async () => {
    const { fetcher, calls } = makePanelFetcher();
    render(<><Toaster /><TaskCollaborationPanel taskId="t-1" fetcher={fetcher} /></>);

    await screen.findByTestId('task-collaboration-panel');
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/comments'))).toBe(true));

    // 输入 @提及 与 Markdown 加粗
    const input = screen.getByLabelText('发表评论');
    fireEvent.change(input, { target: { value: '第一版正文 **重点** @u-2' } });
    fireEvent.click(screen.getByRole('button', { name: '发表评论' }));

    await screen.findByText('重点');
    expect(screen.getByText('重点').tagName).toBe('STRONG');
    await screen.findByText('@小明');
    const createCall = calls.find((c) => c.url.endsWith('/comments') && c.method === 'POST');
    expect(String(createCall?.body?.body)).toContain('@u-2');

    // 回复：先验证取消按钮收起回复框并清空草稿
    const row1 = document.querySelector('[data-comment-id="cm-1"]') as HTMLElement;
    fireEvent.click(within(row1).getByRole('button', { name: '回复' }));
    fireEvent.change(within(row1).getByLabelText('回复内容'), { target: { value: '这条草稿应当被取消清空' } });
    fireEvent.click(within(row1).getByRole('button', { name: '取消' }));
    expect(within(row1).queryByLabelText('回复内容')).toBeNull();

    fireEvent.click(within(row1).getByRole('button', { name: '回复' }));
    const reopenedReply = within(row1).getByLabelText('回复内容') as HTMLTextAreaElement;
    expect(reopenedReply.value).toBe('');
    fireEvent.change(reopenedReply, { target: { value: '这是回复' } });
    fireEvent.click(within(row1).getByRole('button', { name: '发表回复' }));
    await screen.findByText('这是回复');

    // 编辑并查看历史
    fireEvent.click(within(row1).getByRole('button', { name: '编辑' }));
    fireEvent.change(within(row1).getByLabelText('编辑评论内容'), { target: { value: '第三版' } });
    fireEvent.click(within(row1).getByRole('button', { name: '保存评论修改' }));
    await screen.findByText('第三版');

    fireEvent.click(within(row1).getByRole('button', { name: '历史' }));
    await screen.findByTestId('comment-history-cm-1');
    expect(screen.getByText('第一版正文 **重点** @u-2')).toBeTruthy();

    // 软删除 -> 占位展示
    fireEvent.click(within(row1).getAllByRole('button', { name: '删除' }).find((el) => el.tagName === 'BUTTON')!);
    const pcBox = (document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement)?.closest('[data-slot="popover-content"]') as HTMLElement;
    expect(pcBox).toBeTruthy();
    fireEvent.click(within(pcBox).getByRole('button', { name: '删除' }));
    await waitFor(() => expect(document.querySelector('[data-comment-id="cm-1"]')).toBeNull());
    expect(screen.queryByText('该评论已删除')).toBeNull();
    await waitFor(() => {
      const toasts = Array.from(document.querySelectorAll('[data-slot="toast"][data-type="success"]'));
      expect(toasts.some((t) => t.textContent?.includes('评论已删除'))).toBe(true);
    });
    // 回复内容仍保留
    expect(screen.getByText('这是回复')).toBeTruthy();
  });

  it('关注切换与活动流展示（含脱敏星号）', async () => {
    const { fetcher, calls } = makePanelFetcher();
    render(<TaskCollaborationPanel taskId="t-1" fetcher={fetcher} />);

    await screen.findByTestId('task-collaboration-panel');
    const clickWatch = () => fireEvent.click(within(screen.getByTestId('watch-toggle')).getByRole('button'));
    clickWatch();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/watch') && c.method === 'POST')).toBe(true));
    clickWatch();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith('/watch') && c.method === 'DELETE')).toBe(true));

    fireEvent.click(within(screen.getByTestId('collab-tabs')).getByText('活动记录'));
    await waitFor(() => expect(screen.getByTestId('activity-list').textContent).toContain('***'));
    expect(screen.getByTestId('activity-list').textContent).toContain('更新任务');
  });

  it('Bot 摘要评论展示标记且不提供编辑删除历史；人类回复唤醒时触发 onTaskChanged', async () => {
    const botComment: Item = {
      id: 'cm-bot-1', taskId: 't-1', parentCommentId: null, body: '[Bot 等待反馈] 方案 Bot：需要确认环境',
      kind: 'bot', createdBy: 'bot-1', authorName: '方案 Bot', mentionPrincipalIds: [],
      createdAt: '2026-12-29T01:00:00Z', updatedAt: '2026-12-29T01:00:00Z', editedAt: null, deleted: false, version: 1, replies: [],
    };
    const { fetcher } = makePanelFetcher({ seedComments: [botComment], wakeOnBody: '预发环境' });
    const onTaskChanged = vi.fn();
    const { container } = render(<TaskCollaborationPanel taskId="t-1" fetcher={fetcher} onTaskChanged={onTaskChanged} />);

    await waitFor(() => expect(screen.getByText('Bot 摘要')).toBeTruthy());
    const botCard = container.querySelector('[data-comment-id="cm-bot-1"]') as HTMLElement;
    expect(within(botCard).getByText('[Bot 等待反馈] 方案 Bot：需要确认环境')).toBeTruthy();
    expect(within(botCard).queryByRole('button', { name: '编辑' })).toBeNull();
    expect(within(botCard).queryByRole('button', { name: '删除' })).toBeNull();
    expect(within(botCard).queryByRole('button', { name: '历史' })).toBeNull();

    // 对 Bot 摘要直接点回复并回复唤醒内容
    fireEvent.click(within(botCard).getByRole('button', { name: '回复' }));
    const replyInput = within(botCard).getByPlaceholderText(/回复/);
    fireEvent.change(replyInput, { target: { value: '预发环境已就绪，继续吧' } });
    fireEvent.click(within(botCard).getByRole('button', { name: '发表回复' }));

    await waitFor(() => expect(onTaskChanged).toHaveBeenCalled());
  });
});
