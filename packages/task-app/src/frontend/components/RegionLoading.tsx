'use client';

import { LoadingOverlay, Spinner, Text } from '@pactor-app/ui/components';
import type { ReactNode } from 'react';

export interface RegionLoadingProps {
  loading: boolean;
  hasData: boolean;
  text?: string;
  minHeight?: number;
  children: ReactNode;
}

/**
 * 区域级加载包装：
 * - 加载中且当前区域无数据时只渲染纯 loading 占位，不挂载空表格/空看板，避免露出「暂无数据」空态文案；
 * - 加载中已有旧数据时保留旧数据并叠加局部半透明加载层；
 * - 非加载态原样输出 children，不引入额外 DOM 容器影响布局。
 */
export function RegionLoading({ loading, hasData, text = '加载中…', minHeight = 220, children }: RegionLoadingProps) {
  if (loading && !hasData) {
    return (
      <div
        className="region-loading-state"
        role="status"
        aria-live="polite"
        style={{
          minHeight,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 10,
          borderRadius: 8,
          background: 'var(--muted, rgba(127, 127, 127, 0.05))',
        }}
      >
        <Spinner size="default" />
        <Text size="small" type="secondary">{text}</Text>
      </div>
    );
  }

  if (loading) {
    return (
      <LoadingOverlay loading={true} text={text}>
        <div style={{ minWidth: 0 }}>{children}</div>
      </LoadingOverlay>
    );
  }

  return <>{children}</>;
}
