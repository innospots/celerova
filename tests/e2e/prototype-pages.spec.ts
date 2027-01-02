import { expect, test } from '@playwright/test'
import { loginAs } from './support/auth.js'
import { PRIMARY_PAGES } from './support/page-manifest.js'

test.describe('prototype pages', () => {
  test('登录页保留品牌说明、表单和失败反馈', async ({ page }) => {
    await page.goto('/login')

    await expect(page.getByText('人与 Agent 协同的任务工作台')).toBeVisible()
    await expect(page.getByPlaceholder('请输入用户名')).toBeVisible()
    await expect(page.getByPlaceholder('请输入密码')).toBeVisible()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()

    await page.getByPlaceholder('请输入用户名').fill('admin')
    await page.getByPlaceholder('请输入密码').fill('wrong-password')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await expect(page.getByText('用户名或密码错误')).toBeVisible({ timeout: 15_000 })
    await expect(page).toHaveURL(/\/login$/)
  })

  test('所有一级页面和任务详情深链保留产品结构与 Mock 数据', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(error.message))

    await loginAs(page)

    for (const entry of PRIMARY_PAGES) {
      await page.goto(entry.path)
      await expect(
        page.getByTestId(entry.readyTestIds[0]!),
        `${entry.title} ready landmark`,
      ).toBeVisible({ timeout: 20_000 })

      for (const testId of entry.requiredTestIds ?? []) {
        await expect(
          page.getByTestId(testId).first(),
          `${entry.title} missing ${testId}`,
        ).toBeVisible({ timeout: 15_000 })
      }
      for (const text of entry.requiredTexts ?? []) {
        await expect(
          page.getByText(text, { exact: true }).first(),
          `${entry.title} missing text ${text}`,
        ).toBeVisible({ timeout: 15_000 })
      }

      await expect(page.getByText(/页面不存在：/)).toHaveCount(0)
      await expect(page.getByText(/^加载失败：/)).toHaveCount(0)
    }

    expect(pageErrors).toEqual([])
  })

  test('项目五视图、项目详情、空项目和设置分区均可访问', async ({ page }) => {
    await loginAs(page)
    await page.goto('/projects')
    await expect(page.getByTestId('project-workbench')).toBeVisible({ timeout: 20_000 })

    for (const [label, testId] of [
      ['概览', 'pv-overview'],
      ['列表', 'pv-list'],
      ['泳道', 'pv-swimlane'],
      ['甘特', 'pv-gantt'],
      ['日历', 'pv-calendar'],
    ] as const) {
      await page.getByRole('radio', { name: label, exact: true }).click()
      await expect(page.getByTestId(testId)).toBeVisible({ timeout: 15_000 })
    }

    for (const [label, testId] of [
      ['成员', 'pv-members'],
      ['进度', 'pv-progress'],
      ['设置', 'pv-settings'],
    ] as const) {
      await page.getByRole('button', { name: label, exact: true }).click()
      await expect(page.getByTestId(testId)).toBeVisible({ timeout: 15_000 })
    }

    await page.goto('/projects?projectId=proj-default&detail=1')
    await expect(page.getByTestId('project-detail-dialog')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText('项目 ID：proj-default')).toBeVisible()

    await page.goto('/projects?projectId=proj-empty')
    await expect(page.getByTestId('project-workbench')).toBeVisible({ timeout: 20_000 })
    await page.getByRole('radio', { name: '列表', exact: true }).click()
    await expect(page.getByTestId('pv-list')).toBeVisible()
    await expect(page.getByText(/暂无任务|暂无数据|没有数据/).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test('任务详情、看板深链、空状态和设置/消息关键分区完整', async ({ page }) => {
    await loginAs(page)

    await page.goto('/tasks/board?taskId=seed-1')
    await expect(page.getByTestId('task-board-view')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByTestId('detail-custom-fields')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('core-fields-editor')).toBeVisible()
    await expect(page.getByTestId('task-labels-editor')).toBeVisible()

    await page.goto('/tasks/detail?taskId=does-not-exist')
    await expect(page.getByTestId('task-detail-state')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('无法打开任务详情')).toBeVisible()

    await page.goto('/messages')
    await expect(page.getByTestId('notification-center-view')).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: '订阅偏好' }).click()
    await expect(page.getByTestId('notification-prefs-panel')).toBeVisible()
    await expect(page.locator('[data-notification-id]').first()).toBeVisible({ timeout: 15_000 })

    await page.goto('/members')
    await expect(page.getByTestId('members-table')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: '打开设置' })).toBeVisible()

    await page.goto('/tasks/settings')
    await expect(page.getByTestId('task-fields-settings')).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('[data-status-scheme-designer="true"]')).toBeVisible()
    await expect(page.locator('[data-field-access-matrix="true"]')).toBeVisible()
    await expect(page.getByTestId('type-bindings-card')).toBeVisible()
  })
})
