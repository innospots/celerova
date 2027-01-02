import { expect, test, type Locator, type Page } from '@playwright/test'
import { browserApi, loginAs } from './support/auth.js'

function uniqueName(prefix: string): string {
  return `${prefix} ${Date.now()}`
}

async function expectNotice(page: Page, text: string): Promise<void> {
  await expect(page.getByText(text, { exact: true }).first()).toBeVisible({
    timeout: 15_000,
  })
}

async function selectComboboxOption(
  trigger: Locator,
  optionName: string,
): Promise<void> {
  await trigger.click()
  await trigger.page().getByRole('option', { name: optionName, exact: true }).click()
}

test.describe('prototype interactions', () => {
  test('工作台快捷创建任务，刷新后仍可检索', async ({ page }) => {
    await loginAs(page)
    const title = uniqueName('工作台快捷任务')

    await page
      .getByTestId('workspace-top-actions')
      .getByRole('button', { name: '新建任务', exact: true })
      .click()
    await expect(page.getByTestId('workspace-create-dialog')).toBeVisible()
    await page.getByLabel('快捷新建任务标题').fill(title)
    await page
      .getByTestId('workspace-create-dialog')
      .getByRole('button', { name: '创建任务', exact: true })
      .click()

    await expect(
      page.getByText(`已创建「${title}」`, { exact: false }),
    ).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(page.getByTestId('workspace-workbench')).toBeVisible({
      timeout: 20_000,
    })
    await page.getByPlaceholder('搜索 / 快捷命令').fill(title)
    await expect(page.getByText(title, { exact: true }).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test('项目内创建任务、保存项目信息和视图，刷新后仍生效', async ({ page }) => {
    await loginAs(page)
    const taskTitle = uniqueName('项目快捷任务')
    const viewName = uniqueName('项目保存视图')

    await page.goto('/projects')
    await expect(page.getByTestId('project-workbench')).toBeVisible({
      timeout: 20_000,
    })

    await page
      .getByTestId('project-toolbar')
      .getByRole('button', { name: '新建', exact: true })
      .click()
    await expect(page.getByTestId('project-create-dialog')).toBeVisible()
    await page.getByLabel('项目内快捷新建').fill(taskTitle)
    await page
      .getByTestId('project-create-dialog')
      .getByRole('button', { name: '确认新建', exact: true })
      .click()
    await expect(
      page.getByText(`已创建「${taskTitle}」`, { exact: false }),
    ).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(page.getByTestId('project-workbench')).toBeVisible({
      timeout: 20_000,
    })
    const createdTaskResponse = await browserApi(
      page,
      `/api/v1/tasks?search=${encodeURIComponent(taskTitle)}&limit=20`,
    )
    expect(createdTaskResponse.status).toBe(200)
    expect(JSON.stringify(createdTaskResponse.json)).toContain(taskTitle)

    await page
      .getByTestId('project-toolbar')
      .getByRole('button', { name: '保存视图', exact: true })
      .click()
    await page.getByLabel('视图名称').fill(viewName)
    await page.getByRole('button', { name: '确认保存视图', exact: true }).click()
    await expectNotice(page, '视图已保存')

    await page.reload()
    await expect(page.getByTestId('project-workbench')).toBeVisible({
      timeout: 20_000,
    })
    await page
      .getByTestId('project-toolbar')
      .getByRole('button', { name: '保存视图', exact: true })
      .click()
    await expect(
      page.getByRole('button', { name: viewName, exact: true }),
    ).toBeVisible({ timeout: 15_000 })

    await page
      .getByTestId('project-topbar')
      .getByRole('button', { name: '设置', exact: true })
      .click()
    await expect(page.getByTestId('pv-settings')).toBeVisible()
    const nameInput = page.getByLabel('项目名称设置')
    const originalName = await nameInput.inputValue()
    const renamed = uniqueName('项目改名')
    await nameInput.fill(renamed)
    await page.getByRole('button', { name: '保存项目信息', exact: true }).click()
    await expectNotice(page, '项目信息已保存')

    await page.reload()
    await expect(page.getByTestId('project-workbench')).toBeVisible({
      timeout: 20_000,
    })
    await page
      .getByTestId('project-topbar')
      .getByRole('button', { name: '设置', exact: true })
      .click()
    await expect(page.getByLabel('项目名称设置')).toHaveValue(renamed)

    await page.getByLabel('项目名称设置').fill(originalName)
    await page.getByRole('button', { name: '保存项目信息', exact: true }).click()
    await expectNotice(page, '项目信息已保存')
  })

  test('任务看板创建、拖拽、字段标签保存、过滤与固定导航可持久化', async ({
    page,
  }) => {
    await loginAs(page)
    const taskTitle = uniqueName('看板持久任务')
    const labelName = uniqueName('看板新标签')
    const savedFilterName = uniqueName('看板过滤标签')
    const externalDoc = `https://example.com/e2e/${Date.now()}`

    await page.goto('/tasks/board')
    await expect(page.getByTestId('task-board-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.locator('[data-column-id="active"]')).toBeVisible({
      timeout: 15_000,
    })
    const initialPinnedCount = await page
      .getByTestId('pinned-nav-list')
      .locator('[data-nav-entry]')
      .count()

    await page
      .getByTestId('open-create-task')
      .getByRole('button', { name: '新建任务', exact: true })
      .click()
    await expect(page.getByTestId('create-task-dialog')).toBeVisible()
    await page.getByLabel('任务标题').fill(taskTitle)
    await page
      .getByTestId('create-task-dialog')
      .getByRole('button', { name: '创建任务', exact: true })
      .click()
    await expectNotice(page, '任务已创建')

    const createdCard = page.getByRole('button', {
      name: new RegExp(taskTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    })
    await expect(createdCard).toBeVisible({ timeout: 15_000 })
    await createdCard.dragTo(page.locator('[data-column-id="active"]'))
    await expect(
      page.locator('[data-column-id="active"]').getByText(taskTitle, { exact: true }),
    ).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(page.getByTestId('task-board-view')).toBeVisible({
      timeout: 20_000,
    })
    const activeCard = page
      .locator('[data-column-id="active"] [data-card-id]')
      .filter({ hasText: taskTitle })
    await expect(activeCard).toHaveCount(1, { timeout: 15_000 })
    await activeCard.getByRole('button').click()
    await expect(page.getByTestId('detail-custom-fields')).toBeVisible()

    await page
      .locator('[data-custom-field="businessValue"] input')
      .fill('7')
    await page
      .locator('[data-custom-field="externalDocUrl"] input')
      .fill(externalDoc)
    await page
      .getByTestId('save-custom-fields')
      .getByRole('button', { name: '保存自定义属性', exact: true })
      .click()
    await expectNotice(page, '自定义属性已保存')

    await page
      .getByTestId('core-fields-editor')
      .getByRole('radio', { name: '紧急', exact: true })
      .click()
    await page
      .getByTestId('save-core-fields')
      .getByRole('button', { name: '保存执行信息', exact: true })
      .click()
    await expectNotice(page, '执行信息已保存')

    await page.getByLabel('详情新标签名称').fill(labelName)
    await page.getByRole('button', { name: '新建并添加标签', exact: true }).click()
    await expectNotice(page, '标签已添加')

    await page
      .getByTestId('saved-query-nav-panel')
      .getByRole('button', { name: '保存当前筛选', exact: true })
      .click()
    await page.getByLabel('过滤标签名称').fill(savedFilterName)
    await page.getByRole('button', { name: '保存过滤标签', exact: true }).click()
    await expectNotice(page, '过滤标签已保存')

    await page.getByRole('button', { name: '固定状态', exact: true }).click()
    await expectNotice(page, '维度已固定到导航')

    await page.reload()
    await expect(page.getByTestId('task-board-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(
      page
        .getByTestId('saved-query-list')
        .getByRole('button', { name: savedFilterName, exact: true }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(
      page.getByTestId('pinned-nav-list').locator('[data-nav-entry]'),
    ).toHaveCount(initialPinnedCount + 2)

    const persistedCard = page
      .locator('[data-column-id="active"] [data-card-id]')
      .filter({ hasText: taskTitle })
    await persistedCard.getByRole('button').click()
    await expect(page.getByTestId('detail-custom-fields')).toBeVisible()
    await expect(
      page.locator('[data-custom-field="businessValue"] input'),
    ).toHaveValue('7')
    await expect(
      page.locator('[data-custom-field="externalDocUrl"] input'),
    ).toHaveValue(externalDoc)
    await expect(
      page
        .getByTestId('core-fields-editor')
        .getByRole('radio', { name: '紧急', exact: true }),
    ).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByTestId('task-labels-editor')).toContainText(labelName)
  })

  test('任务详情目标、属性、评论、关注与状态流转刷新后保留', async ({ page }) => {
    await loginAs(page)
    const goal = uniqueName('任务目标')
    const comment = uniqueName('任务评论')

    await page.goto('/tasks/detail?taskId=seed-2')
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })

    await page.getByRole('button', { name: '编辑目标', exact: true }).click()
    await page.getByPlaceholder('补充任务目标与验收要求…').fill(goal)
    await page.getByRole('button', { name: '保存目标', exact: true }).click()
    await expectNotice(page, '目标已保存')

    await page.getByRole('button', { name: '编辑属性', exact: true }).click()
    const priorityTrigger = page.getByTestId('task-detail-left').getByRole('combobox').first()
    await selectComboboxOption(priorityTrigger, '紧急')
    await page.getByRole('button', { name: '保存属性', exact: true }).click()
    await expectNotice(page, '属性已保存')

    await page.getByLabel('发表评论').fill(comment)
    await page
      .getByTestId('task-collaboration-panel')
      .getByRole('button', { name: '发表评论', exact: true })
      .click()
    await expectNotice(page, '评论已发表')

    const followButton = page.getByRole('button', { name: '关注任务', exact: true })
    if ((await followButton.count()) > 0) {
      await followButton.click()
    } else {
      await page
        .getByRole('button', { name: '已关注（取消关注）', exact: true })
        .click()
      await page.getByRole('button', { name: '关注任务', exact: true }).click()
    }
    await expect(
      page.getByRole('button', { name: '已关注（取消关注）', exact: true }),
    ).toBeVisible()

    if (
      await page
        .getByRole('button', { name: '开始执行', exact: true })
        .isVisible()
        .catch(() => false)
    ) {
      await page.getByRole('button', { name: '开始执行', exact: true }).click()
      await expect(page.getByText(/状态已更新为/).first()).toBeVisible()
    }

    await page.reload()
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByText(goal, { exact: true })).toBeVisible()
    await expect(page.getByTestId('task-detail-left')).toContainText('紧急')
    await expect(page.getByText(comment, { exact: true })).toBeVisible()
    await expect(
      page.getByRole('button', { name: '已关注（取消关注）', exact: true }),
    ).toBeVisible()
  })

  test('任务交付、送审、审核通过与运行生命周期可持久化', async ({ page }) => {
    await loginAs(page)
    const artifactTitle = uniqueName('交付产物')
    const botName = uniqueName('原型执行 Bot')

    await page.goto('/tasks/detail?taskId=seed-4')
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })

    await page.getByLabel('交付标题').fill(artifactTitle)
    await page.getByLabel('验收标准').fill('E2E 验收标准')
    await page
      .getByPlaceholder('支持 Markdown 的交付说明与自检结果')
      .fill('原型阶段交付说明')
    await page.getByLabel('交付链接').fill('https://example.com/deliverable')
    await page.getByText('同时提交审核', { exact: true }).click()
    await page
      .getByTestId('task-review-submit-form')
      .getByRole('button', { name: '提交交付版本', exact: true })
      .click()
    await expectNotice(page, '已提交交付并发起审核')
    await expect(page.getByText(artifactTitle, { exact: true }).first()).toBeVisible()

    await page
      .getByTestId('reviews-list')
      .getByRole('button', { name: '通过审核', exact: true })
      .click()
    await expectNotice(page, '审核已通过')

    await page.getByRole('tab', { name: /运行记录/ }).click()
    await expect(page.getByTestId('run-profile-segmented')).toBeVisible()
    await page.getByLabel('新Bot名称').fill(botName)
    await page
      .getByRole('button', { name: '注册 Bot 到当前项目', exact: true })
      .click()
    await expectNotice(page, 'Bot 已注册并加入项目')

    await page
      .getByRole('button', { name: '创建排队执行', exact: true })
      .click()
    await expectNotice(page, 'Run 已创建排队')
    await page
      .getByRole('button', { name: '拉取领取下一个 Run', exact: true })
      .click()
    await expectNotice(page, '已拉取领取下一个 Run（进入运行中）')
    await expect(page.locator('[data-run-id]').first()).toContainText('运行中')

    await page
      .getByRole('button', { name: '创建排队执行', exact: true })
      .click()
    await expectNotice(page, 'Run 已创建排队')
    const simulateRunButton = page
      .getByRole('button', { name: '模拟执行一次', exact: true })
      .last()
    await simulateRunButton.locator('xpath=ancestor::*[@data-run-id][1]').hover()
    await simulateRunButton
      .click()
    await expectNotice(page, '模拟执行完成（任务业务状态不变，请审核交付）')

    await page
      .getByRole('button', { name: '创建排队执行', exact: true })
      .click()
    await expectNotice(page, 'Run 已创建排队')
    const simulateDeliverButton = page
      .getByRole('button', { name: '模拟交付并送审', exact: true })
      .last()
    await simulateDeliverButton.locator('xpath=ancestor::*[@data-run-id][1]').hover()
    await simulateDeliverButton
      .click()
    await expectNotice(page, '交付已提交并送审，请审核验收')

    await page
      .getByRole('button', { name: '管理 Bot 执行凭证', exact: true })
      .click()
    await page.getByLabel('Token名称').fill(uniqueName('执行凭证'))
    await page.getByRole('button', { name: '签发 Token', exact: true }).click()
    await expect(page.getByTestId('issued-bot-secret')).toBeVisible({
      timeout: 15_000,
    })
    await expectNotice(page, 'Bot 执行 Token 已签发')

    await page.reload()
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByText(artifactTitle, { exact: true }).first()).toBeVisible()
    await page.getByRole('tab', { name: /运行记录/ }).click()
    await expect(page.getByText(botName, { exact: true }).first()).toBeVisible()
    await expect(page.locator('[data-run-id]')).toHaveCount(3, { timeout: 15_000 })
  })

  test('任务父子关系与关联关系可新增并在刷新后保留', async ({ page }) => {
    await loginAs(page)

    await page.goto('/tasks/detail?taskId=seed-4')
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    await page.getByRole('tab', { name: '关联任务', exact: true }).click()
    await expect(page.getByTestId('task-relations-panel')).toBeVisible()

    await page.getByLabel('搜索父任务').fill('设计系统模型')
    const parentCandidate = page
      .getByTestId('parent-candidates')
      .getByRole('button', { name: /设计系统模型/ })
    await expect(parentCandidate).toBeVisible({ timeout: 15_000 })
    await parentCandidate.click()
    await expectNotice(page, '父任务已更新')

    await page.getByRole('tab', { name: '关联任务', exact: true }).click()
    await page
      .getByTestId('rel-type-segmented')
      .getByRole('radio', { name: '关联引用', exact: true })
      .click()
    await page.getByLabel('搜索关联任务').fill('接口与权限联调')
    const relationCandidate = page
      .getByTestId('relation-candidates')
      .getByRole('button', { name: /接口与权限联调/ })
    await expect(relationCandidate).toBeVisible({ timeout: 15_000 })
    await relationCandidate.click()
    await expectNotice(page, '关系已添加')

    await page.reload()
    await expect(page.getByTestId('task-detail-page')).toBeVisible({
      timeout: 20_000,
    })
    await page.getByRole('tab', { name: '关联任务', exact: true }).click()
    await expect(page.getByTestId('task-relations-panel')).toContainText('设计系统模型')
    await expect(page.getByTestId('task-relations-panel')).toContainText('接口与权限联调')
  })

  test('里程碑创建、编辑、添加任务、主归属和归档可持久化', async ({ page }) => {
    await loginAs(page)
    const milestoneName = uniqueName('E2E 里程碑')
    const editedName = uniqueName('E2E 里程碑已编辑')
    const quickTask = uniqueName('里程碑任务')

    await page.goto('/milestones')
    await expect(page.getByTestId('milestones-view')).toBeVisible({
      timeout: 20_000,
    })
    await page
      .getByTestId('open-create-milestone')
      .getByRole('button', { name: '新建里程碑', exact: true })
      .click()
    await expect(page.getByTestId('create-milestone-drawer')).toBeVisible()
    await page.getByLabel('里程碑名称').fill(milestoneName)
    await page
      .getByTestId('create-milestone-drawer')
      .getByRole('button', { name: '创建里程碑', exact: true })
      .click()

    await expectNotice(page, '里程碑已创建')
    await expect(page.getByTestId('milestone-detail')).toBeVisible({
      timeout: 15_000,
    })
    await expect(page.getByTestId('create-milestone-drawer')).toHaveCount(0)

    await page.getByRole('button', { name: '编辑信息', exact: true }).click()
    await page.getByLabel('编辑里程碑标题').fill(editedName)
    await page
      .getByRole('button', { name: '保存里程碑修改', exact: true })
      .click()
    await expectNotice(page, '里程碑已更新')
    await expect(page.getByTestId('milestone-detail')).toContainText(editedName)

    await page.getByLabel('里程碑内新建任务标题').fill(quickTask)
    await page
      .getByRole('button', { name: '快速创建并加入', exact: true })
      .click()
    const linkedRow = page.locator('[data-milestone-task]').filter({ hasText: quickTask })
    await expect(linkedRow).toBeVisible({ timeout: 15_000 })
    const setPrimary = linkedRow.getByRole('button', { name: '设为主归属', exact: true })
    if ((await setPrimary.count()) > 0) {
      await linkedRow.hover()
      await setPrimary.click()
    }
    await expect(linkedRow.getByText('主归属', { exact: true })).toBeVisible({
      timeout: 15_000,
    })

    await page
      .getByTestId('milestone-detail')
      .locator('button[data-slot="button"]')
      .filter({ hasText: '归档' })
      .click()
    await page
      .getByRole('button', { name: '归档', exact: true })
      .last()
      .click()
    await expectNotice(page, '里程碑已归档（关联任务未删除）')
    await expect(page.getByTestId('milestone-detail')).toHaveCount(0)

    await page.reload()
    await expect(page.getByTestId('milestones-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByText(editedName, { exact: true })).toHaveCount(0)
    await page.getByText('包含已归档', { exact: true }).click()
    await expect(page.getByText(editedName, { exact: true })).toBeVisible({
      timeout: 15_000,
    })
  })

  test('消息已读、稍后处理、订阅偏好与全部已读可持久化', async ({ page }) => {
    await loginAs(page)
    await page.goto('/messages')
    await expect(page.getByTestId('notification-center-view')).toBeVisible({
      timeout: 20_000,
    })
    const firstRow = page.locator('[data-notification-id]').first()
    await expect(firstRow).toBeVisible({ timeout: 15_000 })
    const notificationId = await firstRow.getAttribute('data-notification-id')
    expect(notificationId).toBeTruthy()
    const savedRow = page.locator(`[data-notification-id="${notificationId}"]`)

    const initialReadButton = savedRow
      .getByRole('button', { name: /标为(已读|未读)/ })
      .first()
    const initialReadLabel = (await initialReadButton.innerText()).trim()
    const toggledLabel = initialReadLabel === '标为已读' ? '标为未读' : '标为已读'
    await savedRow.hover()
    await initialReadButton.click()
    await expect(
      savedRow.getByRole('button', { name: toggledLabel, exact: true }),
    ).toBeVisible({ timeout: 15_000 })

    await page.reload()
    await expect(page.getByTestId('notification-center-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(
      page
        .locator(`[data-notification-id="${notificationId}"]`)
        .getByRole('button', { name: toggledLabel, exact: true }),
    ).toBeVisible({ timeout: 15_000 })

    const rowForSnooze = page.locator(`[data-notification-id="${notificationId}"]`)
    await rowForSnooze.hover()
    await rowForSnooze.getByRole('button', { name: '1小时后', exact: true }).click()
    await expectNotice(page, '已稍后处理 1 小时')
    await page.reload()
    await expect(page.getByTestId('notification-center-view')).toBeVisible({
      timeout: 20_000,
    })
    await page.getByRole('switch', { name: '显示稍后处理', exact: true }).click()
    await expect(
      page.locator(`[data-notification-id="${notificationId}"]`),
    ).toContainText('稍后处理至：', { timeout: 15_000 })

    await page.getByRole('button', { name: '订阅偏好', exact: true }).click()
    await expect(page.getByTestId('notification-prefs-panel')).toBeVisible()
    const mentionSwitch = page.getByRole('switch', { name: '提及通知', exact: true })
    const wasChecked = (await mentionSwitch.getAttribute('aria-checked')) === 'true'
    await mentionSwitch.click()
    await page.getByRole('button', { name: '保存订阅偏好', exact: true }).click()
    await expectNotice(page, '订阅偏好已保存')

    await page.reload()
    await expect(page.getByTestId('notification-center-view')).toBeVisible({
      timeout: 20_000,
    })
    await page.getByRole('button', { name: '订阅偏好', exact: true }).click()
    await expect(
      page.getByRole('switch', { name: '提及通知', exact: true }),
    ).toHaveAttribute('aria-checked', wasChecked ? 'false' : 'true')

    await page.getByRole('switch', { name: '提及通知', exact: true }).click()
    await page.getByRole('button', { name: '保存订阅偏好', exact: true }).click()
    await expectNotice(page, '订阅偏好已保存')

    await page.getByRole('button', { name: '全部标为已读', exact: true }).click()
    await expectNotice(page, '已全部标为已读')
    await page.reload()
    await expect(page.getByTestId('notification-center-view')).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByText('未读 0', { exact: true }).first()).toBeVisible({
      timeout: 15_000,
    })
  })

  test('设置中心字段、标签、状态方案、权限与类型绑定可保存', async ({ page }) => {
    await loginAs(page)
    const fieldName = uniqueName('E2E 属性')
    const labelName = uniqueName('E2E 标签')

    await page.goto('/tasks/settings')
    await expect(page.getByTestId('task-fields-settings')).toBeVisible({
      timeout: 20_000,
    })

    await page.getByRole('button', { name: '新增属性', exact: true }).click()
    await expect(page.getByTestId('field-draft-dialog')).toBeVisible()
    await page.getByLabel('field-name').fill(fieldName)
    await page
      .getByTestId('field-draft-dialog')
      .getByRole('button', { name: '保存字段', exact: true })
      .click()
    await expectNotice(page, '属性已保存')
    await expect(page.getByTestId('field-draft-dialog')).toHaveCount(0)

    await page.getByRole('button', { name: '新建标签', exact: true }).click()
    await expect(page.getByTestId('label-create-dialog')).toBeVisible()
    await page.getByLabel('新标签名称').fill(labelName)
    await page
      .getByTestId('label-create-dialog')
      .getByRole('button', { name: '确认新建', exact: true })
      .click()
    await expectNotice(page, '标签已创建')
    await expect(page.getByTestId('label-create-dialog')).toHaveCount(0)

    await page.getByRole('button', { name: '保存方案', exact: true }).click()
    await expectNotice(page, '状态方案已保存')
    await page
      .getByRole('button', { name: '保存权限配置', exact: true })
      .click()
    await expectNotice(page, '字段权限配置已保存')
    await page.getByRole('button', { name: '保存类型绑定', exact: true }).click()
    await expectNotice(page, '类型绑定已保存')

    await page.reload()
    await expect(page.getByTestId('task-fields-settings')).toBeVisible({
      timeout: 20_000,
    })
    await expect(
      page.locator('[data-field-row]').filter({ hasText: fieldName }),
    ).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(labelName, { exact: true })).toBeVisible({
      timeout: 15_000,
    })
  })

  test('主题保存后刷新保持，并在结束时恢复默认主题', async ({ page }) => {
    await loginAs(page)
    await page.goto('/settings/themes')
    await expect(page.getByTestId('appearance-page')).toBeVisible({
      timeout: 20_000,
    })
    const defaultTheme = page.getByRole('button', { name: '青灰冷调', exact: true })
    const targetTheme = page.getByRole('button', { name: '朱草绛红', exact: true })
    await expect(defaultTheme).toHaveAttribute('aria-pressed', 'true')

    await targetTheme.click()
    await page.getByRole('button', { name: '保存并应用', exact: true }).click()
    await expectNotice(page, '外观设置已保存并应用')

    try {
      await page.reload()
      await expect(page.getByTestId('appearance-page')).toBeVisible({
        timeout: 20_000,
      })
      await expect(
        page.getByRole('button', { name: '朱草绛红', exact: true }),
      ).toHaveAttribute('aria-pressed', 'true')
    } finally {
      await page
        .getByRole('button', { name: '青灰冷调', exact: true })
        .click()
      await page.getByRole('button', { name: '保存并应用', exact: true }).click()
      await expectNotice(page, '外观设置已保存并应用')
    }
  })
})
