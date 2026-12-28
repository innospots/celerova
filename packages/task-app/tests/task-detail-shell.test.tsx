// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { __resetForTests } from '@pactor-pro/license';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskDetailShell } from '../src/frontend/components/TaskDetailShell';

describe('TaskDetailShell 业务详情壳（归属 task-app 模块）', () => {
  beforeEach(() => {
    __resetForTests();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('业务状态、Run 状态、Review 审核提示分离展示，状态按钮只发意图回调', () => {
    const onStatusAction = vi.fn();
    render(
      <TaskDetailShell
        title="Detail item 1"
        statusLabel="Review"
        runStatusLabel="running"
        reviewNotice="Artifact v2 locked"
        statusActions={[{ id: 'approve', label: 'Approve', targetStatusId: 'st-done' }]}
        onStatusAction={onStatusAction}
      />,
    );
    expect(screen.getByText('Detail item 1')).toBeTruthy();
    expect(document.querySelector('[data-detail-biz-status]')?.textContent).toContain('Review');
    expect(document.querySelector('[data-detail-run-status]')?.textContent).toContain('running');
    expect(document.querySelector('[data-detail-review-notice]')?.textContent).toContain('Artifact v2 locked');

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onStatusAction).toHaveBeenCalledWith('approve', 'st-done');
    // 组件不自行改写 props 状态
    expect(document.querySelector('[data-detail-biz-status]')?.textContent).toContain('Review');
  });

  it('properties 用 MetaFieldInput 编辑回传值；只放行白名单固定插槽', () => {
    const onFieldChange = vi.fn();
    const slotRegistry = {
      has: (name: string) => name === 'ext.note',
      get: (name: string) =>
        name === 'ext.note'
          ? (props: Record<string, unknown>) => <div data-slot-note>{String(props.text ?? 'slot-ok')}</div>
          : undefined,
    };
    render(
      <TaskDetailShell
        title="Props detail"
        properties={[{ field: { fieldId: 'summary', label: 'Summary', valueType: 'text' }, value: 'initial' }]}
        onFieldChange={onFieldChange}
        slotComponents={slotRegistry}
        slotContributions={{
          'detail.sidebar.afterProperties': [{ componentId: 'ext.note', order: 1, binding: { text: 'from slot' } }],
          'detail.main.internalForbidden': [{ componentId: 'ext.note', binding: { text: 'must-not-render' } }],
        }}
      />,
    );

    const input = screen.getByDisplayValue('initial');
    fireEvent.change(input, { target: { value: 'changed' } });
    expect(onFieldChange).toHaveBeenCalledWith('summary', 'changed');

    expect(document.querySelector('[data-slot-note]')?.textContent).toBe('from slot');
    expect(screen.queryByText('must-not-render')).toBeNull();
  });
});
