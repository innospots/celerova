// @vitest-environment jsdom
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const navState = vi.hoisted(() => ({ cookieValue: undefined as string | undefined }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (name === 'pactor_demo_session' && navState.cookieValue ? { value: navState.cookieValue } : undefined),
  }),
}));

vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));


import { createRuntimeContext, DslRenderer } from '@pactor-app/runtime';
import { CelerovaLogin } from '../apps/web-shell/src/frontend/CelerovaLogin';
import WorkspaceCatchAllPage from '../apps/web-shell/src/app/(workspace)/[...slug]/page';

describe('登录页默认账号与提交 loading', () => {
  it('默认填入 admin/admin123，提交后显示 loading 并在 errorVisible 后恢复', async () => {
    const onSubmit = vi.fn();
    const runtimeContext = createRuntimeContext();
    const wrap = (el: React.ReactElement) => <DslRenderer context={runtimeContext}>{el}</DslRenderer>;
    const { container, rerender } = render(wrap(<CelerovaLogin onSubmit={onSubmit} submitText="登录" />));

    const inputs = Array.from(container.querySelectorAll('input'));
    const passwordInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const usernameInput = inputs.find((el) => el.type !== 'password') as HTMLInputElement;
    expect(usernameInput?.value).toBe('admin');
    expect(passwordInput?.value).toBe('admin123');

    const form = container.querySelector('form') as HTMLFormElement;
    expect(form).toBeTruthy();
    fireEvent.submit(form);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ username: 'admin', password: 'admin123' });
    await waitFor(() => expect(screen.getByText('登录中…')).toBeTruthy());

    rerender(wrap(<CelerovaLogin onSubmit={onSubmit} submitText="登录" errorVisible />));
    await waitFor(() => {
      const btn = container.querySelector('button[type="submit"]') as HTMLButtonElement;
      expect(btn?.textContent).toContain('登录');
      expect(btn?.disabled).toBe(false);
    });
  });
});

describe('页面未登录跳转登录页守卫', () => {
  const originalCwd = process.cwd();
  beforeEach(() => {
    navState.cookieValue = undefined;
    process.chdir(path.resolve(originalCwd, 'apps/web-shell'));
  });
  afterEach(() => {
    process.chdir(originalCwd);
  });

  it('未登录访问 /workspace 重定向到 /login', async () => {
    await expect(WorkspaceCatchAllPage({ params: Promise.resolve({ slug: ['workspace'] }) })).rejects.toThrow('REDIRECT:/login');
  });

  it('已登录访问 /workspace 正常渲染，访问 /login 回到 /workspace', async () => {
    navState.cookieValue = 'admin';
    await expect(WorkspaceCatchAllPage({ params: Promise.resolve({ slug: ['workspace'] }) })).resolves.toBeNull();
    await expect(WorkspaceCatchAllPage({ params: Promise.resolve({ slug: ['login'] }) })).rejects.toThrow('REDIRECT:/workspace');
  });

  it('未登录访问 /login 正常渲染不重定向', async () => {
    await expect(WorkspaceCatchAllPage({ params: Promise.resolve({ slug: ['login'] }) })).resolves.toBeNull();
  });
});
