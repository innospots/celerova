// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster, toastManager } from '@pactor-app/ui/ui';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { TaskSettingsView } from '../src/frontend/components/TaskSettingsView';
import { StatusSchemeDesigner } from '../src/frontend/components/StatusSchemeDesigner';
import { FieldAccessMatrix } from '../src/frontend/components/FieldAccessMatrix';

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

function expectOnlyPactorControls(root: HTMLElement) {
  expect(root.querySelectorAll('input:not([data-slot]):not([aria-hidden="true"]), select, button:not([data-slot])')).toHaveLength(0);
}

function makeSettingsFetcher() {
  return vi.fn(async (url: string) => {
    if (url.startsWith('/api/v1/fields')) {
      return { ok: true, status: 200, json: async () => ({ fields: [] }) } as Response;
    }
    if (url.startsWith('/api/v1/task-types/')) {
      return { ok: true, status: 200, json: async () => ({ bindings: [] }) } as Response;
    }
    if (url.startsWith('/api/v1/labels')) {
      return { ok: true, status: 200, json: async () => ({ labels: [] }) } as Response;
    }
    return { ok: true, status: 200, json: async () => ({}) } as Response;
  });
}

describe('任务设置 Pactor 原生块与 header 结构', () => {
  it('TaskSettingsView 顶部统一 header，其余配置区块放在 header 下方且控件均为 Pactor', async () => {
    render(
      <>
        <Toaster />
        <TaskSettingsView fetcher={makeSettingsFetcher()} />
      </>,
    );

    const header = await screen.findByTestId('settings-header');
    expect(header.tagName).toBe('HEADER');
    expect(header.classList.contains('app-sticky-head')).toBe(true);
    expect(within(header).getByRole('heading', { name: '设置' })).toBeTruthy();
    expect(within(header).getByRole('button', { name: '字段与标签' })).toBeTruthy();
    expect(within(header).getByRole('button', { name: '状态方案' })).toBeTruthy();
    expect(within(header).getByRole('button', { name: '字段权限' })).toBeTruthy();

    const body = screen.getByTestId('settings-body');
    expect(body.previousElementSibling).toBe(header);
    expect(body.contains(document.querySelector('[data-status-scheme-designer]'))).toBe(true);
    expect(body.contains(document.querySelector('[data-field-access-matrix]'))).toBe(true);

    await screen.findByText('任务属性字典');
    for (const sel of ['[data-status-scheme-designer]', '[data-field-access-matrix]', '[data-testid="task-fields-settings"]']) {
      const el = document.querySelector(sel) as HTMLElement;
      expectOnlyPactorControls(el);
    }
  });

  it('StatusSchemeDesigner 使用 Pactor 控件编辑状态与流转矩阵，规则在 Dialog 中编辑', async () => {
    const onChange = vi.fn();
    render(
      <StatusSchemeDesigner
        categories={[{ value: 'cat-build', label: '执行' }]}
        defaultValue={{
          version: 1,
          defaultStatus: 's1',
          statuses: [
            { id: 's1', name: '待规划', category: 'cat-build', initial: true, enabled: true },
            { id: 's2', name: '推进中', category: 'cat-build', enabled: true },
          ],
          transitions: [{ from: 's1', to: 's2', enabled: true }],
        }}
        onChange={onChange}
      />,
    );

    const root = document.querySelector('[data-status-scheme-designer]') as HTMLElement;
    expectOnlyPactorControls(root);

    const nameInput = screen.getByLabelText('status-name-s1');
    expect(nameInput.getAttribute('data-slot')).toBe('input');
    fireEvent.change(nameInput, { target: { value: '规划中' } });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      statuses: expect.arrayContaining([expect.objectContaining({ id: 's1', name: '规划中' })]),
    }));

    fireEvent.click(within(document.querySelector('[data-add-status]') as HTMLElement).getByRole('button'));
    expect(document.querySelectorAll('[data-status-row]').length).toBe(3);

    const cell = document.querySelector('[data-transition-cell="s1->s2"]') as HTMLElement;
    expect(cell.textContent ?? '').not.toContain('允许');
    expectOnlyPactorControls(root);
    expect(root.querySelector('.scheme-pactor-head [data-save-status-scheme]')).toBeTruthy();

    const ruleWrap = root.querySelector('[data-transition-rule="s1->s2"] [data-slot="hover-card-trigger-wrap"]') as HTMLElement;
    expect(ruleWrap).toBeTruthy();
    const ruleBtn = ruleWrap.querySelector('button') as HTMLButtonElement;
    fireEvent.click(ruleBtn);
    const ruleDialog = await screen.findByTestId('transition-rule-dialog');
    expect(ruleDialog.getAttribute('data-slot')).toBe('dialog-content');
    const ruleBody = document.querySelector('[data-transition-editor]') as HTMLElement;
    expect(ruleBody.closest('[data-slot="dialog-content"]')).toBe(ruleDialog);
    expect(root.querySelector('[data-transition-editor]')).toBeNull();
    fireEvent.change(within(ruleDialog).getByLabelText('transition-confirm-message'), { target: { value: '确认推进到下一状态？' } });
    fireEvent.click(within(ruleDialog).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('transition-rule-dialog')).toBeNull());

    fireEvent.click(root.querySelector('[data-graph-preview-toggle] button') as HTMLElement);
    const graphDialog = await screen.findByTestId('graph-preview-dialog');
    expect(graphDialog.getAttribute('data-slot')).toBe('dialog-content');
    expect(graphDialog.querySelectorAll('.graph-flow-row').length).toBeGreaterThan(0);
    expect(root.querySelector('[data-graph-preview]')).toBeNull();
    fireEvent.click(within(graphDialog).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('graph-preview-dialog')).toBeNull());

    fireEvent.click(within(cell).getByRole('switch'));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      transitions: [],
    }));
  });

  it('状态列表支持 Popconfirm 删除并清理关联流转，初始状态删除被拦截并提示 Message', async () => {
    const onChange = vi.fn();
    render(
      <>
        <Toaster />
        <StatusSchemeDesigner
          categories={[{ value: 'cat-build', label: '执行' }]}
          defaultValue={{
            version: 1,
            defaultStatus: 's1',
            statuses: [
              { id: 's1', name: '待规划', category: 'cat-build', initial: true, enabled: true },
              { id: 's2', name: '推进中', category: 'cat-build', enabled: true },
              { id: 's3', name: '已完成', category: 'cat-build', terminal: true, enabled: true },
            ],
            transitions: [
              { from: 's1', to: 's2', enabled: true },
              { from: 's2', to: 's3', enabled: true },
              { from: 's3', to: 's2', enabled: true },
            ],
            disabledMap: { s3: 's2' },
          }}
          onChange={onChange}
        />
      </>,
    );

    const root = document.querySelector('[data-status-scheme-designer]') as HTMLElement;
    expectOnlyPactorControls(root);

    fireEvent.click(screen.getByRole('button', { name: '删除状态 待规划' }));
    await waitFor(() => expect(document.querySelector('[data-slot="toast"]')?.textContent).toContain('默认初始状态不可直接删除'));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '删除状态 推进中' }));
    const pcTitle = await waitFor(() => {
      const el = document.querySelector('[data-slot="popconfirm-title"]') as HTMLElement;
      expect(el?.textContent).toContain('推进中');
      return el;
    });
    expect(onChange).not.toHaveBeenCalled();
    const pcBox = pcTitle.closest('[data-slot="popover-content"]') as HTMLElement;
    fireEvent.click(within(pcBox).getByRole('button', { name: '删除' }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const next = onChange.mock.calls[0][0] as {
      statuses: Array<{ id: string }>;
      transitions: Array<{ from: string; to: string }>;
      disabledMap?: Record<string, string>;
    };
    expect(next.statuses.map((s) => s.id)).toEqual(['s1', 's3']);
    expect(next.transitions).toEqual([]);
    expect(next.disabledMap).toEqual({});
    await waitFor(() => expect(document.querySelectorAll('[data-status-row]').length).toBe(2));
  });

  it('FieldAccessMatrix 使用 Pactor Segmented 与 Select 配置字段权限，条件在 Dialog 中编辑', async () => {
    const onChange = vi.fn();
    render(
      <FieldAccessMatrix
        fields={[
          { fieldId: 'fld_name', label: '任务标题', group: 'base' },
          { fieldId: 'fld_cost', label: '预算成本', group: 'finance', sensitive: true },
        ]}
        roles={[{ roleId: 'r_view', label: '查看者' }]}
        onChange={onChange}
      />,
    );

    const root = document.querySelector('[data-field-access-matrix]') as HTMLElement;
    expectOnlyPactorControls(root);

    const costRow = document.querySelector('[data-access-field-row="fld_cost"]') as HTMLElement;
    fireEvent.click(within(costRow).getByRole('radio', { name: '可编辑' }));
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      rules: expect.objectContaining({
        fld_cost: expect.objectContaining({ r_view: expect.objectContaining({ level: 'editable' }) }),
      }),
    }));

    const nameRow = document.querySelector('[data-access-field-row="fld_name"]') as HTMLElement;
    fireEvent.click(nameRow.querySelector('[data-access-condition] button') as HTMLElement);
    const condDialog = await screen.findByTestId('access-condition-dialog');
    expect(condDialog.getAttribute('data-slot')).toBe('dialog-content');
    expect(condDialog.textContent).toContain('任务标题');
    expect(condDialog.textContent).toContain('查看者');
    expect(root.querySelector('[data-access-condition-panel]')).toBeNull();
    fireEvent.click(within(condDialog).getByRole('button', { name: '关闭' }));
    await waitFor(() => expect(screen.queryByTestId('access-condition-dialog')).toBeNull());

    fireEvent.click(within(root).getByRole('checkbox', { name: '仅看敏感字段' }));
    expect(document.querySelector('[data-access-field-row="fld_cost"]')).toBeTruthy();
    expect(document.querySelector('[data-access-field-row="fld_name"]')).toBeNull();
  });
});
