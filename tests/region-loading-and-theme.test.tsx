// @vitest-environment jsdom
import React from 'react';
import fs from 'node:fs';
import path from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { RegionLoading } from '../packages/task-app/src/frontend/components/RegionLoading';
import { DEFAULT_THEME_SKIN, THEME_STORAGE_KEY } from '../apps/web-shell/src/frontend/theme-preference';
import { GET as appearanceGet } from '../apps/web-shell/src/app/api/settings/appearance/route';

describe('RegionLoading 区域加载行为', () => {
  it('加载中且暂无数据时只显示 loading 占位，不渲染空态文案', () => {
    const { container, queryByText } = render(
      <RegionLoading loading={true} hasData={false} text="正在加载数据…">
        <div>暂无符合条件的任务</div>
      </RegionLoading>,
    );
    expect(queryByText('暂无符合条件的任务')).toBeNull();
    expect(container.querySelector('.region-loading-state')?.textContent).toContain('正在加载数据…');
  });

  it('加载中已有旧数据时保留旧数据并叠加区域遮罩', () => {
    const { getByText, container } = render(
      <RegionLoading loading={true} hasData={true} text="正在刷新…">
        <div>上次加载的任务标题</div>
      </RegionLoading>,
    );
    expect(getByText('上次加载的任务标题')).toBeTruthy();
    expect(container.querySelector('[data-slot="loading-overlay-mask"]')).toBeTruthy();
  });

  it('非加载态原样输出内容（空态仅在真正加载完成且无数据时出现）', () => {
    const { getByText, queryByText } = render(
      <RegionLoading loading={false} hasData={false} text="正在加载">
        <div>暂无符合条件的任务</div>
      </RegionLoading>,
    );
    expect(getByText('暂无符合条件的任务')).toBeTruthy();
    expect(queryByText('正在加载')).toBeNull();
  });
});

describe('主题默认月魄素灰与本地存储优先', () => {
  it('默认主题为月魄素灰 yue-po，存储键为 pactor.theme', () => {
    expect(DEFAULT_THEME_SKIN).toBe('yue-po');
    expect(THEME_STORAGE_KEY).toBe('pactor.theme');
  });

  it('RootLayout 使用默认主题常量且不强制 skin 覆盖 localStorage', () => {
    const src = fs.readFileSync(path.resolve('apps/web-shell/src/app/layout.tsx'), 'utf8');
    expect(src).toContain('<SkinHeadScript defaultSkin={DEFAULT_THEME_SKIN} />');
  });

  it('主题设置页 SkinGallery 使用默认月魄素灰', () => {
    const yamlText = fs.readFileSync(path.resolve('apps/web-shell/src/shell/pages/themes.yaml'), 'utf8');
    expect(yamlText).toContain('type: SkinGallery');
    expect(yamlText).toContain('defaultSkin: "yue-po"');
    expect(yamlText).toContain('allowDefault: false');
  });

  it('外观设置接口返回 204，避免 ShellAppearanceProvider 清空 localStorage 主题', async () => {
    const res = await appearanceGet();
    expect(res.status).toBe(204);
    expect(await res.text()).toBe('');
  });
});
