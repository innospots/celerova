// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { __resetForTests } from '@pactor-pro/license';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProOrFallbackView } from '../src/frontend/components/ProOrFallbackView';
import { ProSummaryOrFallbackPanel } from '../src/frontend/components/ProSummaryOrFallbackPanel';

function BrokenProChild(): never {
  throw new Error('simulated Pro render error');
}

describe('ProOrFallbackView 开源回退边界', () => {
  beforeEach(() => {
    __resetForTests();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('正常时渲染子组件；forceFallback 时渲染开源 Table 回退', () => {
    const { rerender } = render(
      <ProOrFallbackView>
        <div data-testid="pro-child">pro view</div>
      </ProOrFallbackView>,
    );
    expect(screen.getByTestId('pro-child')).toBeTruthy();

    rerender(
      <ProOrFallbackView forceFallback>
        <div data-testid="pro-child">pro view</div>
      </ProOrFallbackView>,
    );
    expect(screen.queryByTestId('pro-child')).toBeNull();
    expect(document.querySelector('table')).not.toBeNull();
  });

  it('Pro 子组件渲染抛异常时被 ErrorBoundary 捕获并降级为开源 Table，不影响外层', () => {
    render(
      <div>
        <span>outer alive</span>
        <ProOrFallbackView>
          <BrokenProChild />
        </ProOrFallbackView>
      </div>,
    );
    expect(screen.getByText('outer alive')).toBeTruthy();
    expect(document.querySelector('table')).not.toBeNull();
  });

  it('resetKey 变化时重置 ErrorBoundary 错误状态并恢复渲染正常子组件', () => {
    function MaybeBroken({ broken }: { broken: boolean }) {
      if (broken) {
        throw new Error('simulated Pro render error');
      }
      return <div data-testid="pro-recovered">recovered pro view</div>;
    }

    const { container, rerender } = render(
      <ProOrFallbackView resetKey="r1">
        <MaybeBroken broken />
      </ProOrFallbackView>,
    );
    expect(container.querySelector('[data-testid="pro-recovered"]')).toBeNull();
    expect(container.querySelector('table')).not.toBeNull();

    rerender(
      <ProOrFallbackView resetKey="r2">
        <MaybeBroken broken={false} />
      </ProOrFallbackView>,
    );
    expect(container.querySelector('[data-testid="pro-recovered"]')).not.toBeNull();
    expect(container.querySelector('table')).toBeNull();
  });

  it('ProSummaryOrFallbackPanel 默认显示 Pro ProgressBreakdownCard，forceFallback 时显示开源 Table', () => {
    const { container, rerender } = render(<ProSummaryOrFallbackPanel completionRate={0.5} />);
    expect(container.querySelector('[data-progress-breakdown]')).not.toBeNull();

    rerender(<ProSummaryOrFallbackPanel forceFallback completionRate={0.5} />);
    expect(container.querySelector('[data-progress-breakdown]')).toBeNull();
    expect(container.querySelector('table')).not.toBeNull();
  });
});
