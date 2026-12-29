# Notifications & Pactor/Pactor Pro UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 完成消息中心后端与 `/messages` Pactor UI 页面，并把既有自建前端组件原生 HTML 控件替换为 Pactor / Pactor Pro 组件。

**Tech Stack:** SQLite (better-sqlite3)、Next.js 16、`@pactor-app/ui/components`（纯 React 组件）、`@pactor-pro/components`、Vitest（node/jsdom）、Playwright。

## Global Constraints

- 严禁 git 写操作；根新路由不导出 `runtime`/`revalidate`；web-shell 路由用 `getShellHandlersForRequest` + 精确相对 import（用 `node path.relative` 计算）。
- 不使用依赖 DSL `useRenderer` 的 `@pactor-app/ui` 容器组件（`Tabs/Table/Dialog/Accordion` 等）；按钮用 Pactor `Button`（注意不透传 `aria-label`/`data-testid`，用文本内容或外层 wrapper `data-testid` 定位）；`Input` 用 `ariaLabel` prop；`Mentions` 用 `label` prop（独立模式透传为内层 textarea 的 aria-label）；`Switch` 用 `'aria-label'` prop；`Textarea` 用 `id` + `<label htmlFor>`。
- `notification-store.ts` 运行时只 import `organization-store`/`errors`（不 import `task-store`/`sqlite-store` 运行时），以便 `collaboration-store`、`task-store`、`sqlite-store` 安全地 import 它而不成环。

### Task 1: Migration v6 与 NotificationNotFoundError

**Files:** `migrations.ts`、`errors.ts`、`task-handlers.ts`（`toErrorResult`）、Test `tests/migrations-and-organization.test.ts`（版本 `[1,2,3,4,5,6]`，count 6）+ `tests/notification-migration.test.ts`。

- [x] 测试 RED → 建 `notification`（含 `UNIQUE(recipient_id, dedupe_key)` 与 inbox 索引）与 `notification_preference` 表 + 错误类/404 映射 → GREEN。

### Task 2: `notification-store.ts` 与业务事件钩子

**Files:**
- Create: `src/modules/store/notification-store.ts`
- Modify: `src/modules/store/collaboration-store.ts`（`createComment` 事务末尾调 `emitCommentNotifications`）、`src/modules/store/task-store.ts`（`updateTaskInTransaction` 负责人/执行者变更通知）、`src/modules/store/sqlite-store.ts`（`transitionTaskInTransaction` 状态类别触发通知与 status watcher 通知）
- Test: `tests/notification-store.test.ts`

**Interfaces (Produces):**
- `NOTIFICATION_KINDS = ['mention', 'feedback', 'review', 'overdue_blocked', 'failure'] as const`，`type NotificationKind`
- `NotificationRecord`（camelCase 字段含 `summary/body` 用 `body`、`dedupeKey`、`aggregateCount`、`readAt`、`snoozedUntil`、`lastEventAt` 等）与 `notificationToApi(record)`（含 `read: boolean` 便利字段）。
- `emitNotification(db, input: { workspaceId, recipientId, kind: NotificationKind, title: string, body?: string, taskId?: string | null, actorId?: string | null, dedupeKey?: string, mode?: 'event' | 'scan', taskEventKey?: string, skipSelf?: boolean }): { record: NotificationRecord | null; emitted: boolean }`（跳过时返回 `{ record: null, emitted: false }`；dedupeKey 缺省 `${kind}:${taskId ?? 'global'}`）
- `emitCommentNotifications(db, input: { workspaceId, taskId, commentId, parentCommentId?: string | null, actorId, mentionPrincipalIds: string[], bodyText: string }): void`
- `emitTaskAssignmentNotifications(db, input: { workspaceId, taskId, title, oldOwnerId, newOwnerId, oldExecutorId, newExecutorId, actorId }): void`
- `emitTaskStatusNotifications(db, input: { workspaceId, taskId, title, ownerId, executorId, targetCategory, fromStatusId, toStatusId, actorId }): void`
- `getNotificationPreferences(db, workspaceId, principalId)` / `updateNotificationPreferences(db, { workspaceId, principalId, preferences }): Record<NotificationKind, boolean>`
- `listNotifications(db, opts: { workspaceId, recipientId, category?: string, unreadOnly?: boolean, includeSnoozed?: boolean, nowIso?: string, todayDay?: string }): { notifications: NotificationRecord[], counts: NotificationCounts }`（内部先跑 `syncOverdueNotifications`）
- `updateNotificationAction(db, input: { id, recipientId, action: 'read'|'unread'|'snooze', snoozePreset?: string, snoozedUntil?: string, nowIso?: string }): NotificationRecord`
- `markNotificationsRead(db, input: { workspaceId, recipientId, ids?: string[], all?: boolean, category?: string, nowIso?: string }): number`

注意 `NotificationCounts` 结构：`{ all: { total, unread }, byCategory: Record<NotificationKind, { total, unread }> }`（UI 统一读 `counts.byCategory` 与 `counts.all`）。

- [x] 写 store 测试覆盖 spec 全部规则（五类事件产生、聚合 count 与 read_at 重置/扫描不重置、自通知跳过、全局偏好与任务 events 过滤、非项目成员/跨空间接收者拒绝、他人通知操作 404、稍后处理到期前后可见性与未读徽标口径、批量已读范围校验）→ RED → 实现 store 与 3 处钩子 → GREEN。

### Task 3: Notification handlers、工厂与双端路由

**Files:**
- Create: `src/modules/server/notification-handlers.ts`（`createNotificationHandlers({ db, actor })`：`handleListNotifications(query)`, `handleUpdateNotification(id, body)`, `handleMarkRead(body)`, `handleGetPreferences()`, `handleUpdatePreferences(body)`）
- Modify: `src/modules/server/default-handlers.ts`（`getNotificationHandlersForActor`）、`apps/web-shell/src/backend/task-handlers.ts`（返回 `notifications` handler）
- Create 8 个路由（根 4 + web-shell 4）：`api/v1/notifications/route.ts`（GET）、`api/v1/notifications/[id]/route.ts`（PATCH）、`api/v1/notifications/read/route.ts`（POST）、`api/v1/notifications/preferences/route.ts`（GET/PUT）。
- Test: `tests/notification-routes.test.ts`（含隔离：A 的通知 B 看不到也改不了；web-shell 401；偏好保存后不再收该类通知）。

### Task 4: `NotificationCenterView` UI 与 `/messages` 页面 + 任务深链

**Files:**
- Create: `packages/task-app/src/frontend/components/NotificationCenterView.tsx`
- Modify: `packages/task-app/module/client.ts`（注册 `NotificationCenterView`）、`apps/web-shell/src/shell/pages/messages.yaml`（body `type: NotificationCenterView`）、`src/modules/server/task-handlers.ts` 或前端 `TaskBoardView.tsx`（支持 `?taskId=` 深链）
- Test: `packages/task-app/tests/notification-center-view.test.tsx`（jsdom）

`NotificationCenterView` props：`{ fetcher?: FieldsFetcher; onOpenTask?: (taskId: string) => void }`（默认 `onOpenTask` 跳 `/tasks/board?taskId=`）。测试选择器：根 `data-testid="notification-center-view"`、外层通知项 `<div data-notification-id={id}>` 内放按钮（Pactor `Button` text 为「标为已读」「1小时后」「明天」「下周」「打开任务」）、类别 `Segmented`（点击文字 `提及` 等）、`Switch` `aria-label="仅看未读"` / `aria-label="显示稍后处理"` / `aria-label="订阅-<kind 中文>"`、`Button`「全部标为已读」「订阅偏好」「保存订阅偏好」。外层 wrapper `<div data-testid={`notification-card-${id}`}>` 供 `within` 测试。
深链：`TaskBoardView` 初始 `selectedId` 读 `window.location.search` 的 `taskId`；mount 后若 query 有 `taskId` 且 `tasks` 加载后未包含它，用 `GET /api/v1/tasks/{id}` 拉取详情并加入 `rawById`/`tasks`（或简单 effect 在首次 snapshot 后执行一次检查）。测试 `TaskBoardView` 可设 `window.history.pushState(null, '', '/tasks/board?taskId=t-custom-1')` 验证自动打开详情面板。

### Task 5: 既有自建组件替换为 Pactor / Pactor Pro 控件

**Files & 替换范围（保留纯布局 div，功能控件全部换 Pactor）：**
- `TaskCollaborationPanel.tsx`：`Segmented` 做 Tab（`options` label 含「评论」「活动记录」；测试点击 `getByRole('radio', { name: ... })` 或 `getByText` —— spike 里 `Segmented` 渲染 `role="radio"` 的 `<button>`，click 有效；为避免与按钮 role 混淆，外层 wrapper 加 `data-testid="collab-tab-comments"` 点击内部按钮）、`Mentions` 评论输入（`label="发表评论"`，`options` 来自 `/members`，输入 `@` 或 `fireEvent.change` 更新 `draft`；显式 mentions 从 draft 里 `@<id>` 后端解析即可，提交也保留 `mentions` 解析数组可选）、`Button`（`回复/发表回复/编辑/保存评论修改/删除/历史/关注` 等，用外层 `data-testid` 或文本区分）、`Input`（`ariaLabel`）、`Markdown`（渲染评论正文 `content`）、`Badge`（`已编辑` 标记）、`Empty`（空评论）。同步更新 `task-collaboration-panel.test.tsx`。
- `TaskBoardView.tsx`：顶部保存查询按钮（可用 `Segmented` 做全部任务/我的任务/高优先级）、`Button`（新建任务、刷新、创建任务、取消、保存自定义属性、关闭详情等，保留外层 `data-testid` wrapper 兼容现有测试 `getByTestId('open-create-task')` —— wrapper 上 `fireEvent.click` 会冒泡触发内部 Button `onClick`？注意：testing-library `fireEvent.click(wrapperDiv)` 只触发 div 自身 onClick 不冒泡向内！React 事件委托在 root 监听冒泡，`fireEvent.click(子元素)` 冒泡到 root，而点击外层 wrapper div 不会经过内部 button，因此不能依赖点击 wrapper 触发内部按钮！**正确做法**：测试用 `within(screen.getByTestId('open-create-task')).getByRole('button')` 点击内部真实 button，或在 wrapper 上挂 `onClick` 转发？用 `within(...).getByRole('button')` 最干净，同步改测试查询即可）。`Input`（`ariaLabel="任务标题"`）替换原生 input，`Segmented` 替换类型与优先级 `<select>`（测试改点选项文本），状态徽标可用 `Badge`。深链测试更新。
- `TaskFieldsSettings.tsx`：`Button`、`Input`（`field-key` 用 `ariaLabel` 或 id+label）、`Switch` 或 `Checkbox`（启用/必填复选框，测试改为点击对应 checkbox role）、`Badge`（字段类型/状态展示）、`Card`（三块容器换 Pactor `Card` 或保留布局 wrapper + Pactor `Card` 均可，统一用 Pactor `Card`）、`Empty`（空字段列表）。同步更新 `field-settings.test.tsx`（注意 `FieldDefinitionEditor` 自带的 `field-name`/`field-value-type`/`data-save-field-definition` 保持不变）。
- `MilestonesView.tsx`：`Button`（各操作按钮，aria-label 需求用可见文本或外层定位；为保证测试精准，行内按钮 `text` 直接用完整动词短语或测试用 `within`）、`Input`（`ariaLabel` 名称/目标日期等）、`Segmented` 或 `Checkbox`（含已归档 `Switch`/`Checkbox`、项目与生命周期筛选可用 `Segmented` 或 `Select` —— 项目列表动态较多时用 `Segmented` 横向换行即可；类型固定 6 项用 `Segmented`）、`Checkbox`（候选任务选择，用 `Checkbox` 组模式 `options` 更简洁：`value: checkedCandidates` + `onChange` —— 组模式一次渲染多个选项，测试勾选哪个？组模式渲染每行 label 与 checkbox，测试 `getByLabelText` 若 Base UI checkbox input 关联 label 可 `fireEvent.click`；先在替换时验证或逐项单选 `Checkbox` 外层包 `<div>`）。同步更新 `milestones-view.test.tsx`。
- 同步把 `MilestonesView` 纯展示成员表格换成 Pactor `Card` 行列表或 `DataTable`（纯展示行用 `Card`/div 行 + Pactor 按钮即可，避免自定义 cell 限制）。

### Task 6: 全量构建、备份迁移 v6 与 Chrome E2E

- [x] `pnpm test`、根 `typecheck` + `build`、`task-app` `tsc` + `build:module`、`web-shell` `tsc` + `build`。
- [x] 真实 `.data` 备份迁移 v6 哈希校验。
- [x] 隔离临时库 + `next start` + `playwright-cli` Chrome：详情用 `Mentions` 实际输入 `@` 选人或输入触发 mention → 生成通知 → `/messages` 查看/聚合/稍后处理/已读/偏好 → 点击「打开任务」跳到 `/tasks/board?taskId=` 并打开详情；检查评论 Markdown 渲染为 HTML；截图目检；清理全部临时产物。
