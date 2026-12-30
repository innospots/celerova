// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster, toastManager } from '@pactor-app/ui/ui';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { MembersView } from '../src/frontend/components/MembersView';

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
});

function makeMembersFetcher(fail = false) {
  const members = [
    { id: 'u-1', name: '张三', kind: 'user', role: 'owner' },
    { id: 'u-2', name: '陈工', kind: 'user', role: 'member' },
    { id: 'b-1', name: '测试 Bot', kind: 'bot', role: 'agent' },
    { id: 'u-3', name: '林产品', kind: 'user', role: 'admin' },
  ];
  const fetcher = vi.fn(async () =>
    fail
      ? ({ ok: false, status: 403, json: async () => ({ reason: 'forbidden' }) }) as unknown as Response
      : ({ ok: true, status: 200, json: async () => ({ members }) }) as unknown as Response,
  );
  return { fetcher, members };
}

describe('MembersView（人员与 Bot 成员名册）', () => {
  it('展示汇总指标与成员表格，支持类型筛选、搜索与跳设置', async () => {
    const onNavigate = vi.fn();
    const mock = makeMembersFetcher();
    render(<MembersView fetcher={mock.fetcher} onNavigate={onNavigate} />);

    const view = await screen.findByTestId('members-view');
    await waitFor(() => expect(view.querySelector('.pactor-agent-table')).toBeTruthy());
    await waitFor(() => expect(view.textContent).toContain('测试 Bot'));

    const header = screen.getByTestId('members-header');
    expect(header.tagName).toBe('HEADER');
    expect(header.classList.contains('app-sticky-head')).toBe(true);
    expect(within(header).getByRole('heading', { name: '成员' })).toBeTruthy();
    expect(header.querySelector('[data-testid="members-stat-total"]')).toBeNull();
    const filterBlock = screen.getByTestId('members-filters');
    expect(filterBlock.previousElementSibling).toBe(header);
    expect(filterBlock.contains(screen.getByTestId('members-stat-total'))).toBe(true);
    expect(header.querySelector('.pactor-agent-table')).toBeNull();

    expect(within(screen.getByTestId('members-stat-total')).getByText('4')).toBeTruthy();
    expect(within(screen.getByTestId('members-stat-user')).getByText('3')).toBeTruthy();
    expect(within(screen.getByTestId('members-stat-bot')).getByText('1')).toBeTruthy();

    expect(view.textContent).toContain('负责人');
    expect(view.textContent).toContain('管理员');
    expect(view.textContent).not.toContain('forbidden');

    fireEvent.click(within(view).getByRole('radio', { name: 'Bot' }));
    await waitFor(() => {
      expect(view.querySelector('.pactor-agent-table')?.textContent).toContain('测试 Bot');
      expect(view.querySelector('.pactor-agent-table')?.textContent).not.toContain('张三');
    });

    fireEvent.click(within(view).getByRole('radio', { name: '全部' }));
    fireEvent.change(view.querySelector('input') as HTMLInputElement, { target: { value: '陈' } });
    await waitFor(() => {
      const text = view.querySelector('.pactor-agent-table')?.textContent ?? '';
      expect(text).toContain('陈工');
      expect(text).not.toContain('林产品');
    });

    fireEvent.click(within(view).getByRole('button', { name: '打开设置' }));
    expect(onNavigate).toHaveBeenCalledWith('/tasks/settings');
  });

  it('加载失败通过 Message 触发全局错误 toast，不渲染内联 alert', async () => {
    const mock = makeMembersFetcher(true);
    const view = render(
      <>
        <Toaster />
        <MembersView fetcher={mock.fetcher} />
      </>,
    );
    await waitFor(() => {
      expect(document.body.querySelector('[data-slot="toast"][data-type="error"]')).toBeTruthy();
    });
    expect(view.container.querySelector('[role="alert"]')).toBeNull();
  });
});
