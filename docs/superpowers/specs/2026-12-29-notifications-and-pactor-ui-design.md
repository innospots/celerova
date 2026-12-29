# 消息中心（通知）与 Pactor/Pactor Pro UI 替换设计

**Goal:** 落地设计文档 5.2 消息中心（提及、待反馈、待审核、逾期/阻塞、失败/异常五类聚合、已读、稍后处理、跳转任务、订阅偏好）并将 `/messages` 占位页替换为真实页面；同时将此前自建前端组件的原生 HTML 控件替换为 Pactor（`@pactor-app/ui/components`）与 Pactor Pro（`@pactor-pro/components`）组件。

## Part A：通知与消息中心后端（Migration v6）

### 数据表
- `notification`：`id` PK（`nt_<16hex>`）、`workspace_id`、`recipient_id`（接收 principal）、`kind`（`'mention'|'feedback'|'review'|'overdue_blocked'|'failure'`）、`title`、`body`（摘要，最多存 300 字符片段）、`task_id`（可空）、`actor_id`（触发者，可空）、`dedupe_key`、`aggregate_count`（默认 1）、`read_at`（已读时间，可空）、`snoozed_until`（稍后处理截止时间 ISO，可空）、`last_event_at`、`created_at`、`updated_at`。**唯一约束 `UNIQUE(recipient_id, dedupe_key)`**。索引 `idx_notification_inbox (workspace_id, recipient_id, last_event_at)`。
- `notification_preference`：`workspace_id`、`principal_id`、`kind`、`enabled`（默认 1）、`updated_at`，PK `(workspace_id, principal_id, kind)`。

### 生成与聚合规则（`notification-store.ts`）
- 五类与订阅映射：`mention` 提及、`feedback` 待反馈/动态、`review` 待审核、`overdue_blocked` 逾期/阻塞、`failure` 失败/异常。
- `emitNotification(...)`：
  1. 事件来源通知默认 `skipSelf`（`recipientId === actorId` 不给自己发事件通知；系统扫描 `mode: 'scan'` 除外）。
  2. 校验 `recipient` 是 workspace active 成员；若有 `taskId` 则校验任务存在且 recipient 能 `canReadProject`（防权限泄露）。
  3. **全局订阅偏好**：查 `notification_preference`，若 `enabled = 0` 跳过（默认全部开启）。注意 `@` mention 默认开启必达，但用户显式关闭全局 mention 偏好也尊重。
  4. **任务级关注订阅事件过滤**：可选 `taskEventKey`（`'mention'|'comment'|'status'|'update'`）；若传了 `taskEventKey` 且 recipient 在该任务有 `task_participant` watcher 行，则其 `events_json` 数组**必须包含该 key** 才投递；未关注该任务的人不受任务级 events 限制（只受全局 preference 约束）。同一接收者同一条评论若同时命中 mention 与 feedback 规则，**只发 mention，不重复发 feedback**（mention 因偏好被跳过时允许回退发 feedback）。
  5. **重复事件聚合**：按 `(recipient_id, dedupe_key)` 查已有记录：
     - 不存在：插入，`aggregate_count = 1`、`read_at = NULL`。
     - 已存在：`mode: 'event'` 时 `aggregate_count + 1`、更新 `title`/`body`/`last_event_at`/`updated_at`，并将 `read_at` 重置为 NULL（新动态重新浮现）；`mode: 'scan'`（逾期扫描）只更新 `body`/`last_event_at`，**不增加计数也不重置已读**。
- **业务事件触发点（均在原事务内调用，保证原子性）**：
  - `collaboration-store.ts` `createComment` 成功后：调 `emitCommentNotifications`：
    - 提及收件人：`mentionPrincipalIds`（过滤本人）→ `kind: 'mention'`，`dedupeKey: 'mention:<taskId>'`，`taskEventKey: 'mention'`。
    - 待反馈收件人集合 = 订阅含 `'comment'` 的任务 watchers ∪ （有 `parentCommentId` 时父评论作者）− 本次评论作者 − 已发 mention 的收件人 → 对其中可读项目者发 `kind: 'feedback'`，`dedupeKey: 'feedback:<taskId>'`（传 `taskEventKey` 仅对 watcher 生效：父评论作者非 watcher 时也应收到回复反馈，因此父评论作者单独调用不传 `taskEventKey`，watcher 调用传 `'comment'`）。
  - `task-store.ts` `updateTaskInTransaction`：当 `ownerId` 或 `executorId(assignee_id)` 实际变更且新值非 null 时，给新负责人/新执行者（非 actor 本人）发 `kind: 'feedback'`，`dedupeKey: 'assignment:<taskId>'`（标题「指派给你处理：<任务标题>」），不传 `taskEventKey`（改派是强责任信号，只受全局 feedback 偏好约束）。同步更新 `activity` 已有逻辑不变。
  - `sqlite-store.ts` `transitionTaskInTransaction`：状态迁移提交前按 `targetCategory` 触发：
    - `'review'`：给 `row.owner_id`（非迁移人）发 `kind: 'review'`，`dedupeKey: 'review:<taskId>'`，`taskEventKey: undefined`（负责人待审核信号）。同时给含 `'status'` 订阅事件的任务 watchers（非 actor、非已通知负责人）发聚合 `feedback` 状态动态（`dedupeKey: 'status:<taskId>'`）。
    - `'blocked'`：给 `owner_id` / `assignee_id`（非迁移人、可读项目者，去重）发 `kind: 'overdue_blocked'`，`dedupeKey: 'blocked:<taskId>'`。同样给含 `'status'` 订阅的 watchers 发聚合 `feedback` 状态动态。
    - 其他状态类别：给含 `'status'` 订阅的 watchers 发聚合 `feedback` 状态动态（`dedupeKey: 'status:<taskId>'`）。同一任务多次状态变更聚合成一条，不刷屏。
- **逾期扫描 `syncOverdueNotifications(db, workspaceId, recipientId, todayDay?)`**：
  - 查询该 workspace 中 `owner_id = recipientId OR assignee_id = recipientId`、未归档、`status_category NOT IN ('done','canceled')`、`due_day` 非空且 `< todayDay` 的任务；过滤 recipient 可读项目者；对每个任务以 `dedupeKey = 'overdue:<taskId>'`、kind `'overdue_blocked'`、`mode: 'scan'`（不重置已读/不增计数）、`taskEventKey` 不传调用 upsert（同时检查全局 `overdue_blocked` 偏好）。

### 查询与操作
- `listNotifications(db, { workspaceId, recipientId, category?, unreadOnly?, includeSnoozed? })`：先执行逾期扫描；默认过滤 `snoozed_until IS NULL OR snoozed_until <= now`；按类别过滤（`category` 为空或 `'all'` 不过滤）；`unreadOnly` 时只返回 `read_at IS NULL`；排序 `last_event_at DESC, id DESC`。`counts` 基于**未在稍后处理期内**的通知计算：`all: { total, unread }` 及五个 kind 各自的 `{ total, unread }`（与列表徽标一致）。
- `updateNotificationAction(db, { id, recipientId, action: 'read'|'unread'|'snooze', snoozePreset?, snoozedUntil? })`：
  - 校验 `id` 属于 `recipientId`（否则 `NotificationNotFoundError` 404）。
  - `read` 置 `read_at = now`；`unread` 置 `read_at = NULL`。
  - `snooze`：计算截止 ISO（优先 `snoozedUntil` 合法 ISO 且 > now；否则 `snoozePreset`：`1h` 加 1 小时、`tomorrow` 次日 09:00（Asia/Shanghai）、`nextWeek` 加 7 天；默认 `1h`）。非法时间返回 400 `invalid_snooze_until`。设置 `snoozed_until`，保留 `read_at`（未读稍后处理项到期再出现仍未读，且不在稍后处理期间计入徽标未读数）。返回最新 notification。
- `markNotificationsRead(db, { workspaceId, recipientId, ids?, all?, category? })`：批量置 `read_at = now`（仅 `recipient_id = recipientId` 且当前未读的行；`ids` 给定按 id 过滤；否则 `all` 或按 `category`；若无 ids 且非 all/category 则 400 `invalid_read_scope`）。返回更新条数。
- `getNotificationPreferences` / `updateNotificationPreferences`：默认五类全 true，部分更新布尔值，非法 kind 键或值非 boolean 返回 400 `invalid_notification_preferences`；写审计与 outbox。

### REST 接口（根与 web-shell 双挂载）
- `GET /api/v1/notifications`（query：`category`、`unreadOnly=true`、`includeSnoozed=true`）→ `{ notifications, counts }`。
- `PATCH /api/v1/notifications/[id]` body `{ action, snoozePreset?, snoozedUntil? }` → `{ ok: true, notification }`。
- `POST /api/v1/notifications/read` body `{ ids? | all? | category? }` → `{ ok: true, updated }`。
- `GET / PUT /api/v1/notifications/preferences` → `{ preferences }`（PUT 接受 `{ preferences: {...} }` 或平铺对象）。
- 权限：全部要求登录/principal active + workspace membership（复用 `authError`）；只能读写本人通知（`recipient_id = actorId`）。新增 `NotificationNotFoundError` 映射 404。

## Part B：消息中心 UI（`/messages` 页面，100% Pactor/Pactor Pro 组件）

- 新组件 `packages/task-app/src/frontend/components/NotificationCenterView.tsx`，导出注册到 `task-app` `module/client.ts`；把 `apps/web-shell/src/shell/pages/messages.yaml` body 改为 `{ type: NotificationCenterView }`（保留 `id: messages`、路径 `/messages`、菜单「消息」不变；顺带保留 YAML 顶部 dataSources 可去掉或精简，避免重复查询旧 reviewTasks —— body 直接 `type: NotificationCenterView`）。
- 所用组件：`Card`（容器与通知卡，`extra` 放操作按钮）、`Segmented`（类别切换，选项带 `badge` 未读数）、`Switch`（仅看未读、显示稍后处理、订阅偏好开关，`'aria-label'`）、`Button`（`text`/`variant`/`size`/`danger`/`onClick`）、`Badge`（类别标签与未读点）、`Tag`（聚合 `×N`）、`Empty`（空列表）、`Statistic`（未读统计）、`Markdown` 或 `Text`（通知摘要纯文本用 `Text`/段落样式即可，评论摘要用普通文本节点即可避免不必要开销 —— 组件内部安全）。
- 交互：
  - 类别 Segmented 值 `all|mention|feedback|review|overdue_blocked|failure`；未读数来自 `counts.byCategory[kind].unread`（或 `counts.all.unread`）。
  - 每条通知卡：`data-notification-id={id}` 外层 wrapper `<div>` 以便单测定位；未读显示 `Badge`「未读」；显示标题、正文摘要、`aggregateCount > 1` 时 `Tag text={'×' + n}`、时间、`Button`「标为已读」/「标为未读」、稍后处理按钮组（「1小时后」「明天」「下周」点击发 PATCH snooze）、有 `taskId` 时 `Button`「打开任务」触发 `onOpenTask`（默认 `window.location.assign('/tasks/board?taskId=' + encodeURIComponent(taskId))`，单测可注入 `onOpenTask` 断言回调参数）。
  - 订阅偏好面板：5 个 `Switch` 带 label + 「保存订阅偏好」`Button`；未保存修改本地 state，保存 PUT 成功后提示。
- **深链跳转**：`TaskBoardView` 的 `selectedId` 初始 state 从 `window.location.search` 的 `taskId` 读取（client-only 安全判断），若初始任务不在前 200 条查询结果中，则额外调 `GET /api/v1/tasks/{id}` 获取并展示详情（或在查询未命中时静默忽略不可读任务并提示）。简单实现：初始 `selectedId` 读 query；`selected` 改为优先 `tasks.find(...)`，若列表尚未加载到但 `rawById` 也没有时，在 mount 时若有 query `taskId` 则额外请求一次 `GET /api/v1/tasks/{id}` 成功则注入 `rawById` 与 `tasks` 头部。消息中心点击「打开任务」在浏览器中跳到 `/tasks/board?taskId=...` 并自动打开该任务详情。

## Part C：既有自建组件替换为 Pactor / Pactor Pro 组件

约束：只换 UI 控件与视觉容器，不改后端 API 与数据流；保持原有核心业务行为；单测同步更新到新组件的交互方式（已验证的 jsdom 交互）：
- 通用映射：
  - 原生 `<button>` → Pactor `Button`（用 `text` 或 `children`；按钮专属定位用外层 `<div/span data-testid>` 或 `<td>`/`div[data-...]` 包裹 + `within` 查询，不再依赖原生 button 上的 `aria-label` 透传）。
  - 原生文本 `<input>` → Pactor `Input`（`ariaLabel` prop 或 `id` + 外部 `<label htmlFor>`；`value` + `onChange(value: string)`）。注意测试里 `fireEvent.change(el, { target: { value } })` 在 Pactor Input 上有效（已验证）。
  - 原生 `<textarea>` → Pactor `Textarea`（`id` + `<label htmlFor>`，`onChange(value)`）；评论正文输入改用 Pactor `Mentions`（`label="发表评论"` 作 aria-label、`options` 为成员 `label:name, value:id`、输入 `@` 可选人并插入 `@<id>`，提交时后端自动解析提及，同时把解析出的提及 IDs 或正文一并交给原接口）。
  - 原生 `<select>`（少量枚举选项）→ Pactor `Segmented`（选项以按钮形式展示，`onChange(value)`，单测 `fireEvent.click(getByText(...))`）或 Pactor `RadioGroup`；选项较多的类型筛选也适用 `Segmented`（支持横向换行）。`FieldDefinitionEditor` 内部自带的原生控件属于 Pactor blocks 自身实现，不改动。
  - 原生 `<input type="checkbox">` → Pactor `Checkbox`（单选 `value` + `onChange(checked)` + `label` 或外部 `<span>` 包裹定位；组模式 `options` + `value` 数组 + `onChange`）。
  - 状态徽标/标签 → Pactor `Badge`（`text`、`tone`/`variant`）或 `Tag`（`text`）。
  - 卡片容器 `<div style={cardStyle}>` → 可继续保留少量布局 wrapper `<div>`（纯排版 div 不算功能控件）或用 Pactor `Card`（`title`/`extra`/`children` ReactNode）；表格原生 `<table>` 换成 Pactor `Card`/行列表或 Pactor Pro `DataTable`（仅纯展示列时）。
  - 空态 → Pactor `Empty`（`title`/`description`）。
  - `TaskCollaborationPanel`：Tab 按钮换 `Segmented`；评论正文换 `<Markdown content={c.body} />` 渲染 Markdown（补上一轮缺口）；历史列表与活动流用 `Timeline`（`items: { content, time }[]`）或 Pactor `Card`；关注按钮换 `Button`（注意乐观切换保留）。
- 需要修改的组件与测试文件：
  1. `TaskCollaborationPanel.tsx` + `packages/task-app/tests/task-collaboration-panel.test.tsx`（`Mentions` textarea `getByLabelText('发表评论')` `fireEvent.change` 应可输入完整字符串，验证 spike；`Markdown` 渲染正文使精确文本断言适配，如 `**加粗**` 渲染 `<strong>` 验证）。
  2. `MilestonesView.tsx` + `packages/task-app/tests/milestones-view.test.tsx`
  3. `TaskFieldsSettings.tsx` + `packages/task-app/tests/field-settings.test.tsx`
  4. `TaskBoardView.tsx` 自建按钮/创建面板/自定义字段区标签按钮换 Pactor `Button`/`Input` 等 + 保留 `task-board-custom-fields.test.tsx` 通过 + 增加 `?taskId=` 深链单测。

## 验证策略
- Migration v6 测试更新版本序列 `[1..6]`、count 6；通知 store 与路由测试（五类生成、聚合、偏好开关、任务 watch events 过滤、自通知过滤、无权限者不泄露、已读/未读/批量已读、稍后处理到期隐藏与预设计算、他人通知不可操作 404）。
- UI 组件单测覆盖新消息中心与替换后的 4 个组件；全量 `pnpm test`、三包 typecheck、根与 web-shell 生产构建、`task-app` `build:module`。
- 真实 `.data` 备份迁移至 v6 不破坏原数据；真实 Chrome 浏览器 E2E 验证：在详情 `Mentions` 评论提及自己/他人触发通知 → `/messages` 页面出现未读与聚合 → 稍后处理隐藏与恢复、标已读、订阅偏好关闭 → `/tasks/board?taskId=` 深链跳转打开对应详情。
