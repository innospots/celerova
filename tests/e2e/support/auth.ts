import { expect, type Page } from '@playwright/test'

export async function loginAs(
  page: Page,
  username = 'admin',
  password = 'admin123',
): Promise<void> {
  await page.goto('/login')
  await page.getByPlaceholder('请输入用户名').fill(username)
  await page.getByPlaceholder('请输入密码').fill(password)
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await page.waitForURL('**/workspace', { timeout: 20_000 })
  await expect(page.getByTestId('workspace-workbench')).toBeVisible({ timeout: 20_000 })
}

export async function logoutFromUserMenu(page: Page): Promise<void> {
  await page.locator('[data-slot="user-menu-trigger"]').click()
  await page.getByRole('menuitem', { name: '退出登录' }).click()
  await page.waitForURL('**/login', { timeout: 20_000 })
}

export async function browserApi(
  page: Page,
  path: string,
  init: {
    method?: string
    body?: unknown
  } = {},
): Promise<{ status: number; json: Record<string, unknown> }> {
  return page.evaluate(
    async ({ path, init }) => {
      const cookies = document.cookie
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
      const csrf = cookies
        .find((part) => part.startsWith('celerova_csrf='))
        ?.slice('celerova_csrf='.length)
      const headers: Record<string, string> = {}
      headers.accept = 'application/json'
      if (csrf) headers['x-comlino-csrf'] = decodeURIComponent(csrf)
      if (init.body !== undefined) headers['content-type'] = 'application/json'
      const response = await fetch(path, {
        method: init.method ?? 'GET',
        headers,
        credentials: 'include',
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      })
      const json = (await response.json().catch(() => ({}))) as Record<string, unknown>
      return { status: response.status, json }
    },
    { path, init },
  )
}
