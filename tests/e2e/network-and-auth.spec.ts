import { expect, test } from '@playwright/test'
import { browserApi, loginAs, logoutFromUserMenu } from './support/auth.js'

const ALLOWED_API_PREFIXES = [
  '/api/v1/',
  '/api/auth/',
  '/api/runtime-config',
  '/api/sitemap',
  '/api/pages/',
  '/api/tenants',
  '/api/workspaces',
]

function isAllowedApiPath(pathname: string): boolean {
  return ALLOWED_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(prefix),
  )
}

test.describe('network and auth', () => {
  test('未登录访问受保护页面转向登录，登录和退出清理会话', async ({ page }) => {
    await page.goto('/workspace')
    await page.waitForURL('**/login', { timeout: 15_000 })
    await expect(page.getByPlaceholder('请输入用户名')).toBeVisible()

    await loginAs(page)
    await expect(page).toHaveURL(/\/workspace$/)
    await logoutFromUserMenu(page)
    await expect(page).toHaveURL(/\/login$/)

    const sessionCookies = (await page.context().cookies()).filter(
      (cookie) => cookie.name === 'celerova_session',
    )
    expect(sessionCookies).toHaveLength(0)
    const protectedResponse = await browserApi(page, '/api/v1/tasks')
    expect(protectedResponse.status).toBe(401)

    await page.goto('/workspace')
    await page.waitForURL('**/login', { timeout: 15_000 })
  })

  test('业务请求只走 /api/v1 契约端点，写请求携带当前 CSRF', async ({ page }) => {
    const apiPaths: string[] = []
    const businessWrites: Array<{ path: string; csrf: string | undefined }> = []
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (!url.pathname.startsWith('/api/')) return
      apiPaths.push(url.pathname)
      if (
        url.pathname.startsWith('/api/v1/') &&
        !['GET', 'HEAD', 'OPTIONS'].includes(request.method())
      ) {
        businessWrites.push({
          path: url.pathname,
          csrf: request.headers()['x-comlino-csrf'],
        })
      }
    })

    await loginAs(page)
    await page.goto('/workspace')
    await expect(page.getByTestId('workspace-workbench')).toBeVisible({
      timeout: 20_000,
    })
    await page.goto('/tasks/board')
    await expect(page.getByTestId('task-board-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.locator('[data-column-id]').first()).toBeVisible({
      timeout: 15_000,
    })

    await page
      .getByTestId('open-create-task')
      .getByRole('button', { name: '新建任务', exact: true })
      .click()
    await page.getByLabel('任务标题').fill(`网络门禁任务 ${Date.now()}`)
    await page
      .getByTestId('create-task-dialog')
      .getByRole('button', { name: '创建任务', exact: true })
      .click()
    await expect(
      page.getByText('任务已创建', { exact: true }).first(),
    ).toBeVisible({ timeout: 15_000 })

    await page.goto('/settings/themes')
    await expect(page.getByTestId('appearance-page')).toBeVisible({
      timeout: 20_000,
    })

    expect(apiPaths.some((path) => path.startsWith('/api/v1/'))).toBe(true)
    for (const path of apiPaths) {
      expect(isAllowedApiPath(path), `unexpected API path ${path}`).toBe(true)
      expect(path).not.toMatch(/^\/api\/runtime\//)
      expect(path).not.toBe('/api/tasks/query')
      expect(path).not.toBe('/api/tasks/commands')
    }
    const createRequest = businessWrites.find(
      (request) =>
        request.path === '/api/v1/tasks' ||
        request.path === '/api/v1/tasks/query',
    )
    expect(createRequest).toBeDefined()
    expect(createRequest?.csrf).toBeTruthy()
    for (const write of businessWrites) {
      expect(write.csrf, `missing CSRF on ${write.path}`).toBeTruthy()
    }
  })

  test('CSRF、400、404、409 和受限账号 403 均由真实端点触发', async ({
    page,
  }) => {
    await loginAs(page)

    const noCsrf = await page.evaluate(async () => {
      const response = await fetch('/api/v1/tasks', {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ title: '无 CSRF 写请求' }),
      })
      return {
        status: response.status,
        body: (await response.json().catch(() => ({}))) as Record<string, unknown>,
      }
    })
    expect(noCsrf.status).toBe(403)
    expect(noCsrf.body.code).toBe('AUTH.FORBIDDEN')

    const valid = await browserApi(page, '/api/v1/tasks', {
      method: 'POST',
      body: { title: `CSRF 校验任务 ${Date.now()}` },
    })
    expect(valid.status).toBe(201)

    const invalid = await browserApi(page, '/api/v1/tasks', {
      method: 'POST',
      body: { title: '' },
    })
    expect(invalid.status).toBe(400)
    expect(invalid.json.code).toBe('COMMON.VALIDATION_FAILED')

    const notFound = await browserApi(page, '/api/v1/tasks/not-found-task')
    expect(notFound.status).toBe(404)
    expect(notFound.json.code).toBe('RESOURCE.NOT_FOUND')

    const conflict = await browserApi(page, '/api/v1/tasks/seed-1', {
      method: 'PATCH',
      body: { title: '过期版本更新', expectedVersion: 9999 },
    })
    expect(conflict.status).toBe(409)
    expect(conflict.json.code).toBe('RESOURCE.CONFLICT')

    await logoutFromUserMenu(page)
    await loginAs(page, 'viewer', 'viewer123')
    await page.goto('/tasks/board')
    await expect(page.getByTestId('task-board-view')).toBeVisible({
      timeout: 20_000,
    })
    await page
      .getByTestId('open-create-task')
      .getByRole('button', { name: '新建任务', exact: true })
      .click()
    await page.getByLabel('任务标题').fill(`受限账号任务 ${Date.now()}`)
    const forbiddenResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/tasks' &&
        response.request().method() === 'POST',
    )
    await page
      .getByTestId('create-task-dialog')
      .getByRole('button', { name: '创建任务', exact: true })
      .click()
    expect((await forbiddenResponse).status()).toBe(403)
    await expect(
      page
        .getByTestId('create-task-dialog')
        .getByText('当前账号没有执行此操作的权限。', { exact: true }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('task-board-view')).toBeVisible()
    await page
      .getByTestId('create-task-dialog')
      .getByRole('button', { name: '取消', exact: true })
      .click()
    await expect(page.getByTestId('create-task-dialog')).toHaveCount(0)
  })

  test('项目弹窗、看板详情与任务详情深链可从 URL 恢复', async ({ page }) => {
    await loginAs(page)

    await page.goto('/projects?projectId=proj-default&detail=1')
    await expect(page.getByTestId('project-detail-dialog')).toBeVisible({
      timeout: 20_000,
    })
    expect(new URL(page.url()).search).toBe('?projectId=proj-default&detail=1')
    await page.reload()
    await expect(page.getByTestId('project-detail-dialog')).toBeVisible({
      timeout: 20_000,
    })
    expect(new URL(page.url()).searchParams.get('detail')).toBe('1')

    await page.goto('/tasks/board?taskId=seed-1')
    await expect(page.getByTestId('task-board-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByTestId('detail-custom-fields')).toBeVisible({
      timeout: 15_000,
    })
    await page.reload()
    await expect(page.getByTestId('detail-custom-fields')).toBeVisible({
      timeout: 20_000,
    })
    expect(new URL(page.url()).searchParams.get('taskId')).toBe('seed-1')

    await page.goto('/tasks/detail?taskId=seed-1')
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    await page.reload()
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    expect(new URL(page.url()).searchParams.get('taskId')).toBe('seed-1')
  })

  test('页面加载错误不破坏结构，可恢复路径保持可用', async ({ page }) => {
    await loginAs(page)
    await page.goto('/tasks/detail?taskId=does-not-exist')
    await expect(page.getByTestId('task-detail-state')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByText('无法打开任务详情', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: '返回项目', exact: true }).click()
    await expect(page.getByTestId('project-workbench')).toBeVisible({
      timeout: 20_000,
    })
  })
})
