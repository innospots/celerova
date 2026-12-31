// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { PlanChatPanel } from '../src/frontend/components/PlanChatPanel';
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
});

function makeJsonFetcher() {
  return vi.fn(async (_url: string, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { message: string };
    return {
      ok: true,
      status: 200,
      json: async () => ({
        reply: `回复：${body.message}`,
        plan: { title: '任务计划预览', summary: '梳理 → 执行 → 验收', items: [{ title: '第一步确认', estimateDays: 2, dependsOn: null }] },
        scope: { projectId: 'p1', projectName: 'Alpha' },
      }),
    } as unknown as Response;
  });
}

async function chooseSessionOption(trigger: HTMLElement, label: string) {
  fireEvent.click(trigger);
  await waitFor(() => {
    const opts = Array.from(document.querySelectorAll('[role="option"]'));
    expect(opts.some((o) => o.textContent?.trim() === label)).toBe(true);
  });
  const opt = Array.from(document.querySelectorAll('[role="option"]')).find(
    (o) => o.textContent?.trim() === label,
  ) as HTMLElement;
  fireEvent.pointerDown(opt, { button: 0, pointerType: 'mouse' });
  fireEvent.pointerUp(opt, { button: 0, pointerType: 'mouse' });
  fireEvent.click(opt, { button: 0 });
}

describe('PlanChatPanel 多会话与历史切换', () => {
  it('header 提供新会话图标按钮与历史会话下拉框，会话间消息与内联确认卡互不覆盖', async () => {
    const onClose = vi.fn();
    const onNewSessionNotice = vi.fn();
    render(
      <PlanChatPanel
        title="AI 对话 · Alpha"
        greeting="有什么可以帮你？"
        suggestions={[{ label: '测试建议', prompt: '测试建议提示词' }]}
        contexts={[]}
        fetcher={makeJsonFetcher()}
        getProjectId={() => 'p1'}
        resolveProjectMeta={() => ({ projectId: 'p1', projectName: 'Alpha' })}
        planTestId="workspace-plan-preview"
        onConfirm={vi.fn(async () => true)}
        onNewSessionNotice={onNewSessionNotice}
        onClose={onClose}
      />,
    );

    const root = document.querySelector('.plan-chat-panel') as HTMLElement;
    const newBtn = screen.getByRole('button', { name: '新会话' });
    expect(newBtn.textContent).toBe('');
    expect(newBtn.querySelector('svg')).not.toBeNull();
    const historyWrap = screen.getByTestId('chat-history-select');
    const trigger = within(historyWrap).getByRole('combobox');
    expect(trigger.textContent).toContain('新会话');

    const composer = screen.getByPlaceholderText(/输入消息/);
    fireEvent.change(composer, { target: { value: '制定季度发布计划' } });
    fireEvent.keyDown(composer, { key: 'Enter', code: 'Enter', charCode: 13, which: 13 });

    await screen.findByTestId('workspace-plan-preview', undefined, { timeout: 5000 });
    expect(root.textContent).toContain('回复：制定季度发布计划');
    await waitFor(() => expect(trigger.textContent).toContain('制定季度发布计划'));

    fireEvent.click(newBtn);
    await waitFor(() => expect(trigger.textContent).toContain('新会话 2'));
    expect(root.textContent).not.toContain('回复：制定季度发布计划');
    expect(screen.queryByTestId('workspace-plan-preview')).toBeNull();
    expect(onNewSessionNotice).toHaveBeenCalledTimes(1);

    await chooseSessionOption(trigger, '制定季度发布计划');
    await waitFor(() => expect(root.textContent).toContain('回复：制定季度发布计划'));
    expect(screen.getByTestId('workspace-plan-preview')).toBeTruthy();

    await chooseSessionOption(trigger, '新会话 2');
    await waitFor(() => expect(root.textContent).not.toContain('回复：制定季度发布计划'));

    fireEvent.click(screen.getByRole('button', { name: '关闭对话' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('点击起始建议按钮直接使用对应提示词发起对话', async () => {
    const fetcher = makeJsonFetcher();
    render(
      <PlanChatPanel
        title="AI 对话 · Alpha"
        greeting="有什么可以帮你？"
        suggestions={[{ label: '制定版本发布计划', prompt: '帮我制定一个版本发布计划' }]}
        contexts={[]}
        fetcher={fetcher}
        getProjectId={() => 'p1'}
        resolveProjectMeta={() => ({ projectId: 'p1', projectName: 'Alpha' })}
        planTestId="workspace-plan-preview"
        onConfirm={vi.fn(async () => true)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /制定版本发布计划/ }));
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(JSON.parse(String((fetcher.mock.calls[0]?.[1] as RequestInit).body)).message).toBe('帮我制定一个版本发布计划');
    await screen.findByTestId('workspace-plan-preview', undefined, { timeout: 5000 });
    expect((document.querySelector('.plan-chat-panel') as HTMLElement).textContent).toContain('帮我制定一个版本发布计划');
  });

  it('按 storageKey 持久化对话内容：卸载重挂载后恢复该项目历史，不同项目互不串话', async () => {
    const common = {
      title: 'AI 对话',
      greeting: '有什么可以帮你？',
      suggestions: [],
      contexts: [],
      fetcher: makeJsonFetcher(),
      resolveProjectMeta: (d: { scope?: { projectId?: unknown; projectName?: unknown } }) => ({
        projectId: String(d.scope?.projectId ?? 'p1'),
        projectName: String(d.scope?.projectName ?? '项目'),
      }),
      onConfirm: vi.fn(async () => true),
      planTestId: 'workspace-plan-preview',
    };

    const view1 = render(<PlanChatPanel {...common} storageKey="project:p1" getProjectId={() => 'p1'} />);
    fireEvent.change(screen.getByPlaceholderText(/输入消息/), { target: { value: '项目一的里程碑复盘' } });
    fireEvent.keyDown(screen.getByPlaceholderText(/输入消息/), { key: 'Enter', code: 'Enter', charCode: 13, which: 13 });
    await view1.findByTestId('workspace-plan-preview', undefined, { timeout: 5000 });
    expect(view1.container.textContent).toContain('回复：项目一的里程碑复盘');
    view1.unmount();

    const view2 = render(<PlanChatPanel {...common} storageKey="project:p2" getProjectId={() => 'p2'} />);
    expect(view2.container.textContent).not.toContain('回复：项目一的里程碑复盘');
    view2.unmount();

    const view3 = render(<PlanChatPanel {...common} storageKey="project:p1" getProjectId={() => 'p1'} />);
    expect(view3.container.textContent).toContain('回复：项目一的里程碑复盘');
    expect(view3.getByTestId('workspace-plan-preview')).toBeTruthy();
    view3.unmount();
  });
});
