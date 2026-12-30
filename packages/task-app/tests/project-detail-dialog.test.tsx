// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { ProjectDetailDialog } from '../src/frontend/components/ProjectDetailDialog';

beforeAll(() => {
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

afterEach(cleanup);

function makeDetailFetcher() {
  const fetcher = vi.fn(async (url: string): Promise<Response> => {
    const ok = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data }) as Response;
    if (url === '/api/v1/projects/proj-alpha') {
      return ok({
        project: {
          id: 'proj-alpha', name: 'Alpha 发布', ownerId: 'u-1', visibility: 'public', productLine: 'AI 平台',
          status: 'active', version: 3, createdAt: '2026-12-01T08:00:00.000Z', updatedAt: '2026-12-20T08:00:00.000Z',
        },
      });
    }
    if (url === '/api/v1/projects/proj-alpha/members') {
      return ok({
        members: [
          { id: 'u-1', name: '张三', kind: 'user', role: 'admin' },
          { id: 'u-2', name: '陈工', kind: 'user', role: 'editor' },
        ],
      });
    }
    if (url === '/api/v1/members') {
      return ok({ members: [{ id: 'u-1', name: '张三' }, { id: 'u-2', name: '陈工' }] });
    }
    if (url.startsWith('/api/v1/tasks')) {
      return ok({
        rows: [
          { id: 't1', projectId: 'proj-alpha', statusCategory: 'done' },
          { id: 't2', projectId: 'proj-alpha', statusCategory: 'done' },
          { id: 't3', projectId: 'proj-alpha', statusCategory: 'review' },
          { id: 't4', projectId: 'proj-alpha', statusCategory: 'active' },
          { id: 't5', projectId: 'proj-beta', statusCategory: 'todo' },
        ],
      });
    }
    if (url.startsWith('/api/v1/milestones')) {
      return ok({
        milestones: [
          { id: 'm1', projectId: 'proj-alpha', title: 'Alpha M1', targetDay: '2027-01-31' },
          { id: 'm2', projectId: 'proj-beta', title: 'Beta 里程碑', targetDay: '2027-02-28' },
        ],
      });
    }
    throw new Error(`Unexpected fetch ${url}`);
  });
  return fetcher;
}

describe('ProjectDetailDialog 项目详情弹窗', () => {
  it('加载并展示项目基本信息、成员、任务进度与里程碑，支持进入项目工作台与关闭', async () => {
    const fetcher = makeDetailFetcher();
    const onClose = vi.fn();
    const onOpenProject = vi.fn();
    render(<ProjectDetailDialog projectId="proj-alpha" fetcher={fetcher} onClose={onClose} onOpenProject={onOpenProject} />);

    const dialog = await screen.findByTestId('project-detail-dialog');
    await waitFor(() => expect(within(dialog).getByText('产品线：AI 平台')).toBeTruthy());

    expect(within(dialog).getByText('Alpha 发布')).toBeTruthy();
    expect(within(dialog).getByText('公开')).toBeTruthy();

    const membersBox = within(dialog).getByTestId('project-detail-members');
    expect(membersBox.textContent).toContain('张三');
    expect(membersBox.textContent).toContain('陈工');

    const statsBox = within(dialog).getByTestId('project-detail-stats');
    expect(statsBox.textContent).toContain('50%');

    const msBox = within(dialog).getByTestId('project-detail-milestones');
    expect(msBox.textContent).toContain('Alpha M1');
    expect(msBox.textContent).toContain('2027-01-31');
    expect(msBox.textContent).not.toContain('Beta 里程碑');

    fireEvent.click(within(dialog).getByRole('button', { name: '进入项目工作台' }));
    expect(onOpenProject).toHaveBeenCalledWith('proj-alpha');

    fireEvent.click(within(dialog).getByRole('button', { name: '关闭' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
