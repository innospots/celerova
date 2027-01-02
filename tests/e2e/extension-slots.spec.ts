import { expect, test } from '@playwright/test'
import { browserApi, loginAs } from './support/auth.js'

test.describe('extension isolation', () => {
  test('基础 Portal 不安装测试插件时不暴露其页面、API 与任务详情槽', async ({
    page,
  }) => {
    await loginAs(page)

    const probeApi = await browserApi(page, '/api/v1/probe-items')
    expect(probeApi.status).toBe(404)
    expect(probeApi.json.code).toBe('RESOURCE.NOT_FOUND')

    await expect(page.locator('a[href="/probe/overview"]')).toHaveCount(0)
    await page.goto('/probe/overview')
    await expect(page.getByText('页面不存在：/probe/overview', { exact: true })).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByTestId('probe-overview')).toHaveCount(0)

    await page.goto('/tasks/detail?taskId=seed-1')
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByTestId('probe-task-detail-slot')).toHaveCount(0)

    await page.goto('/workspace')
    await expect(page.getByTestId('workspace-workbench')).toBeVisible({
      timeout: 20_000,
    })
    await page.goto('/messages')
    await expect(page.getByTestId('notification-center-view')).toBeVisible({
      timeout: 20_000,
    })
  })
})
