import { expect, test, type Page } from '@playwright/test'
import { loginAs } from '../e2e/support/auth.js'

const FIXED_TIME = new Date('2027-01-02T02:00:00.000Z')
const MOTION_FREEZE_CSS =
  '*,*::before,*::after{animation:none!important;transition:none!important;scroll-behavior:auto!important;caret-color:transparent!important;}'

async function preparePage(page: Page): Promise<void> {
  await page.clock.setFixedTime(FIXED_TIME)
  await page.addInitScript((css) => {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style')
      style.dataset.visualStability = 'true'
      style.textContent = css
      document.head.appendChild(style)
    })
  }, MOTION_FREEZE_CSS)
}

async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('networkidle')
  await page.evaluate(async () => {
    await document.fonts?.ready
  })
}

async function expectScreenshot(page: Page, name: string): Promise<void> {
  await settle(page)
  await expect(page).toHaveScreenshot(name, {
    animations: 'disabled',
    caret: 'hide',
    maxDiffPixelRatio: 0.01,
    scale: 'css',
  })
}

test.describe('visual regression', () => {
  test('登录页', async ({ page }) => {
    await preparePage(page)
    await page.goto('/login')
    await expect(page.getByText('人与 Agent 协同的任务工作台')).toBeVisible()
    await expect(page.getByRole('button', { name: '登录', exact: true })).toBeVisible()
    await expectScreenshot(page, 'login.png')
  })

  test('工作台', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await expect(page.getByTestId('workspace-project-list')).toBeVisible()
    await expect(page.getByTestId('workspace-task-table')).toBeVisible()
    await expectScreenshot(page, 'workspace.png')
  })

  test('项目五视图与项目详情', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/projects')
    await expect(page.getByTestId('project-workbench')).toBeVisible()
    await page.getByRole('radio', { name: '概览', exact: true }).click()
    await expect(page.getByTestId('pv-overview')).toBeVisible()
    await expectScreenshot(page, 'projects-overview.png')

    for (const [label, testId, snapshot] of [
      ['列表', 'pv-list', 'projects-list.png'],
      ['泳道', 'pv-swimlane', 'projects-swimlane.png'],
      ['甘特', 'pv-gantt', 'projects-gantt.png'],
      ['日历', 'pv-calendar', 'projects-calendar.png'],
    ] as const) {
      await page.getByRole('radio', { name: label, exact: true }).click()
      await expect(page.getByTestId(testId)).toBeVisible()
      await expectScreenshot(page, snapshot)
    }

    await page.goto('/projects?projectId=proj-default&detail=1')
    await expect(page.getByTestId('project-detail-dialog')).toBeVisible()
    await expect(page.getByText('项目 ID：proj-default')).toBeVisible()
    await expectScreenshot(page, 'projects-detail-dialog.png')
  })

  test('任务视图与看板详情', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/tasks/board')
    await expect(page.getByTestId('task-board-view')).toBeVisible()
    await expect(page.locator('[data-column-id="active"]')).toBeVisible()
    await expectScreenshot(page, 'task-board.png')

    await page.goto('/tasks/board?taskId=seed-1')
    await expect(page.getByTestId('detail-custom-fields')).toBeVisible()
    await page.getByTestId('detail-custom-fields').scrollIntoViewIfNeeded()
    await expectScreenshot(page, 'task-board-detail.png')
  })

  test('任务详情与运行记录', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/tasks/detail?taskId=seed-1')
    await expect(page.getByTestId('task-detail-page')).toBeVisible()
    await expect(page.getByTestId('task-detail-left')).toBeVisible()
    await expect(page.getByTestId('task-detail-governance')).toBeVisible()
    await expectScreenshot(page, 'task-detail.png')

    await page.getByRole('tab', { name: /运行记录/ }).click()
    await expect(page.getByText('Agent 执行（Run 与租约）', { exact: true })).toBeVisible()
    await expectScreenshot(page, 'task-detail-runs.png')
  })

  test('里程碑列表与详情抽屉', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/milestones')
    await expect(page.getByTestId('milestones-view')).toBeVisible()
    await expect(page.locator('[data-testid="milestones-table"] [data-row]').first()).toBeVisible()
    await expectScreenshot(page, 'milestones.png')

    await page.locator('.pactor-agent-table__title').first().click()
    await expect(page.getByTestId('milestone-detail')).toBeVisible()
    await expect(page.getByRole('region', { name: '关联任务列表' })).toBeVisible()
    await expectScreenshot(page, 'milestone-detail-drawer.png')
  })

  test('消息中心与订阅偏好', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/messages')
    await expect(page.getByTestId('notification-center-view')).toBeVisible()
    await expect(page.locator('[data-notification-id]').first()).toBeVisible()
    await expectScreenshot(page, 'messages.png')

    await page.getByRole('button', { name: '订阅偏好', exact: true }).click()
    await expect(page.getByTestId('notification-prefs-panel')).toBeVisible()
    await expectScreenshot(page, 'message-preferences.png')
  })

  test('成员名册', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/members')
    await expect(page.getByTestId('members-view')).toBeVisible()
    await expect(page.getByTestId('members-table')).toBeVisible()
    await expectScreenshot(page, 'members.png')
  })

  test('设置中心三个分区', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/tasks/settings')
    await expect(page.getByTestId('task-fields-settings')).toBeVisible()
    await expect(page.locator('[data-status-scheme-designer="true"]')).toBeVisible()
    await expect(page.locator('[data-field-access-matrix="true"]')).toBeVisible()
    await expectScreenshot(page, 'settings-fields.png')

    await page
      .getByTestId('settings-header')
      .getByRole('button', { name: '状态方案', exact: true })
      .click()
    await expect(page.locator('[data-status-scheme-designer="true"]')).toBeInViewport()
    await expectScreenshot(page, 'settings-status-scheme.png')

    await page
      .getByTestId('settings-header')
      .getByRole('button', { name: '字段权限', exact: true })
      .click()
    await expect(page.locator('[data-field-access-matrix="true"]')).toBeInViewport()
    await expectScreenshot(page, 'settings-field-access.png')
  })

  test('外观与主题', async ({ page }) => {
    await preparePage(page)
    await loginAs(page)
    await page.goto('/settings/themes')
    await expect(page.getByTestId('appearance-page')).toBeVisible()
    await expect(page.getByRole('button', { name: '保存并应用', exact: true })).toBeVisible()
    await expectScreenshot(page, 'appearance.png')
  })
})
