// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Toaster, toastManager } from '@pactor-app/ui/ui';

import { NotificationCenterView } from '../src/frontend/components/NotificationCenterView';

interface N {
  id: string; recipientId: string; kind: string; title: string; body: string; taskId: string | null;
  dedupeKey: string; aggregateCount: number; readAt: string | null; snoozedUntil: string | null; lastEventAt: string; read?: boolean;
}

function makeCenterFetcher() {
  const calls: Array<{ url: string; method: string; body?: Record<string, unknown> }> = [];
  let prefs = { mention: true, feedback: true, review: true, overdue_blocked: true, failure: true };
  const items: N[] = [
    { id: 'nt-1', recipientId: 'u-1', kind: 'mention', title: '有人提及你', body: '看一下这个', taskId: 't-1', dedupeKey: 'mention:t-1', aggregateCount: 2, readAt: null, snoozedUntil: null, lastEventAt: '2026-12-29T01:00:00Z' },
    { id: 'nt-2', recipientId: 'u-1', kind: 'review', title: '待审核任务A', body: '', taskId: 't-2', dedupeKey: 'review:t-2', aggregateCount: 1, readAt: null, snoozedUntil: null, lastEventAt: '2026-12-29T00:00:00Z' },
  ];

  const computeCounts = () => {
    const nowIso = '2026-12-29T02:00:00Z';
    const visible = items.filter((n) => !n.snoozedUntil || n.snoozedUntil <= nowIso);
    const mk = (k: string) => {
      const list = k === 'all' ? visible : visible.filter((n) => n.kind === k);
      return { total: list.length, unread: list.filter((n) => !n.readAt).length };
    };
    return { all: mk('all'), byCategory: { mention: mk('mention'), feedback: mk('feedback'), review: mk('review'), overdue_blocked: mk('overdue_blocked'), failure: mk('failure') } };
  };

  const fetcher = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    calls.push({ url, method, body });

    if (url.startsWith('/api/v1/notifications?') && method === 'GET') {
      const u = new URL('http://x' + url);
      let list = items.slice();
      if (u.searchParams.get('includeSnoozed') !== 'true') list = list.filter((n) => !n.snoozedUntil);
      const cat = u.searchParams.get('category');
      if (cat && cat !== 'all') list = list.filter((n) => n.kind === cat);
      if (u.searchParams.get('unreadOnly') === 'true') list = list.filter((n) => !n.readAt);
      return { ok: true, status: 200, json: async () => ({ notifications: list.map((n) => ({ ...n, read: !!n.readAt })), counts: computeCounts() }) } as Response;
    }
    if (url.match(/^\/api\/v1\/notifications\/[^/]+$/) && method === 'PATCH') {
      const id = url.split('/').pop()!;
      const idx = items.findIndex((n) => n.id === id)!;
      if (body?.action === 'read') items[idx] = { ...items[idx]!, readAt: '2026-12-29T02:00:00Z' };
      if (body?.action === 'unread') items[idx] = { ...items[idx]!, readAt: null };
      if (body?.action === 'snooze') items[idx] = { ...items[idx]!, snoozedUntil: '2026-12-29T03:00:00Z' };
      return { ok: true, status: 200, json: async () => ({ ok: true, notification: items[idx] }) } as Response;
    }
    if (url === '/api/v1/notifications/read' && method === 'POST') {
      items.forEach((n, i) => { items[i] = { ...n, readAt: n.readAt ?? '2026-12-29T02:00:00Z' }; });
      return { ok: true, status: 200, json: async () => ({ ok: true, updated: 2 }) } as Response;
    }
    if (url === '/api/v1/notifications/preferences' && method === 'GET') {
      return { ok: true, status: 200, json: async () => ({ preferences: prefs }) } as Response;
    }
    if (url === '/api/v1/notifications/preferences' && method === 'PUT') {
      prefs = { ...prefs, ...((body?.preferences as typeof prefs) ?? body) };
      return { ok: true, status: 200, json: async () => ({ preferences: prefs }) } as Response;
    }
    throw new Error(`Unexpected ${method} ${url}`);
  });
  return { fetcher, calls };
}

afterEach(() => { cleanup(); toastManager.close(); });

describe('NotificationCenterView 消息中心（Pactor 组件）', () => {
  it('分类切换、仅看未读、单条已读、稍后处理与全部已读', async () => {
    const { fetcher, calls } = makeCenterFetcher();
    render(<><Toaster /><NotificationCenterView fetcher={fetcher} /></>);

    await screen.findByTestId('notification-center-view');
    const header = screen.getByTestId('messages-header');
    expect(header.tagName).toBe('HEADER');
    expect(header.classList.contains('app-sticky-head')).toBe(true);
    expect(within(header).getByRole('heading', { name: '消息中心' })).toBeTruthy();
    expect(header.querySelector('[data-testid="notification-category-filter"]')).toBeNull();
    const filterBlock = screen.getByTestId('messages-filters');
    expect(filterBlock.previousElementSibling).toBe(header);
    expect(filterBlock.contains(screen.getByTestId('notification-category-filter'))).toBe(true);
    expect(header.querySelector('[data-notification-id]')).toBeNull();
    await waitFor(() => expect(document.querySelectorAll('[data-notification-id]').length).toBe(2));

    // 分类切到 提及
    const filterBox = screen.getByTestId('notification-category-filter');
    fireEvent.click(within(filterBox).getByText('提及'));
    await waitFor(() => expect(calls.some((c) => c.url.includes('category=mention'))).toBe(true));
    await waitFor(() => expect(document.querySelectorAll('[data-notification-id]').length).toBe(1));

    // 切回全部并标为已读第一条
    fireEvent.click(within(filterBox).getByText('全部'));
    await waitFor(() => expect(document.querySelectorAll('[data-notification-id]').length).toBe(2));
    const card1 = document.querySelector('[data-notification-id="nt-1"]') as HTMLElement;
    fireEvent.click(within(card1).getByRole('button', { name: '标为已读' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/notifications/nt-1' && c.method === 'PATCH' && c.body?.action === 'read')).toBe(true));

    // 稍后处理 nt-2 -> 默认列表剩 1 条
    const card2 = document.querySelector('[data-notification-id="nt-2"]') as HTMLElement;
    fireEvent.click(within(card2).getByRole('button', { name: '1小时后' }));
    await waitFor(() => expect(document.querySelectorAll('[data-notification-id]').length).toBe(1));

    // 全部标为已读
    fireEvent.click(screen.getByRole('button', { name: '全部标为已读' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/v1/notifications/read' && c.method === 'POST')).toBe(true));
  });

  it('订阅偏好面板开关与保存、打开任务回调并标记已读', async () => {
    const { fetcher, calls } = makeCenterFetcher();
    const onOpenTask = vi.fn();
    render(<><Toaster /><NotificationCenterView fetcher={fetcher} onOpenTask={onOpenTask} /></>);

    await waitFor(() => expect(document.querySelector('[data-notification-id="nt-1"]')).not.toBeNull());

    fireEvent.click(screen.getByRole('button', { name: '订阅偏好' }));
    const prefsPanel = await screen.findByTestId('notification-prefs-panel');
    expect(prefsPanel.querySelectorAll('.notif-pref-row')).toHaveLength(5);
    await screen.findByText('保存订阅偏好');
    expect((screen.getByRole('button', { name: '保存订阅偏好' }) as HTMLButtonElement).disabled).toBe(true);
    const mentionSwitch = await screen.findByRole('switch', { name: '提及通知' });
    fireEvent.click(mentionSwitch);
    expect((screen.getByRole('button', { name: '保存订阅偏好' }) as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: '保存订阅偏好' }));
    await screen.findByText('订阅偏好已保存');
    const put = calls.find((c) => c.method === 'PUT' && c.url.includes('/preferences'));
    expect(put?.body).toMatchObject({ preferences: { mention: false } });

    const card1 = document.querySelector('[data-notification-id="nt-1"]') as HTMLElement;
    fireEvent.click(within(card1).getByRole('button', { name: '打开任务' }));
    await waitFor(() => expect(onOpenTask).toHaveBeenCalledWith('t-1'));
    expect(calls.some((c) => c.url === '/api/v1/notifications/nt-1' && c.body?.action === 'read')).toBe(true);
  });
});
