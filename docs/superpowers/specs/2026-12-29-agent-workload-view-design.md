# Agent 执行负载与「Agent 正在执行」视图设计

**Goal:** 落实文档 [131] 核心视图中的「Agent 正在执行」与 [532]「人员/Bot 负载」指标：提供工作区级可见 Run 聚合接口（含 Bot 负载与指标汇总），并在任务看板顶部新增「Agent 正在执行」视图切换，支持按执行状态过滤、查看 Bot 负载、跳转任务详情与一键接管。

## 1. 数据与查询
无需新 Migration。所有数据从 `run`、`agent_profile`、`task`、`project` 与 `organization-store.listVisibleProjects` 实时聚合（SQLite）。

### `getAgentWorkload(db, { workspaceId?, actorId, view?, nowIso? })`（`run-store.ts`）
- 权限：仅统计当前用户可读项目（`listVisibleProjects` 返回的 active 项目集合）下未归档任务的 Run；workspace 由 `workspaceId`（默认 `ws-default`）指定。
- 读取前先惰性清理过期租约：找出该 workspace 内 `status='running' AND lease_expires_at <= now` 的 taskId 并调用 `sweepExpiredRunsForTask`，保证「运行中」不含实际已失联的 Run，失联 Run 正确进入 `lostCount` 与异常分类。
- 返回结构：
  - `runs`：按 `updated_at DESC, rowid DESC`（上限 300 条）排序的可见 Run 列表，每项为 `RunDto` 附加 `taskTitle, projectId, taskStatusCategory`；**不含 `leaseToken`**。
  - `summary`（始终按**未经过滤的**可见 Run 计算，切换过滤 tab 时指标稳定）：
    - `runningCount`（`status='running'`）、`queuedCount`、`waitingCount`（`waiting_input | waiting_approval | paused`）、`lostCount`、`failedCount`；
    - `activeCount`（排队+运行+等待+暂停的活跃总数）；
    - `onlineBots`（profile `online` 数，心跳 <90s）、`enabledBots`（启用 profile 数）、`totalBots`（全部 profile 数）。
  - `botLoad`：每个 profile 一项 `{ profileId, principalId, displayName, adapter, online, enabled, queuedCount, runningCount, waitingCount, activeCount }`（统计该 profile 名下当前活跃 Run 数）。
- 过滤参数 `view`（可选，默认 `'active'`）：
  - `'active'`：活跃 Run（`queued/running/waiting_input/waiting_approval/paused`）
  - `'running'`：仅 `running`
  - `'waiting'`：仅 `waiting_input/waiting_approval/paused`
  - `'exception'`：仅 `lost | failed`
  - `'all'`：不过滤返回的全部可见 Run

## 2. REST 接口
- `GET /api/v1/runs?view=...`（根与 `web-shell` 各新增 1 个路由文件；Next 静态段与 `/runs/[id]` 动态段无冲突）。
- handler `handleListRuns(opts?: { view?: string })` 加入 `createRunHandlers`（先 `authError`）；非法 `view` 抛 `ValidationError('invalid_workload_view')`（400）；合法返回 200 `{ runs, summary, botLoad }`。

## 3. UI（Pactor 组件）
### 新组件 `AgentWorkloadPanel.tsx`
props `{ fetcher?: FieldsFetcher; onOpenTask?: (taskId: string) => void }`。
- 挂载拉取 `GET /api/v1/runs?view=all`（一次取回全部可见记录，summary/botLoad 直接用服务端汇总；客户端按 Segmented 过滤 runs，切换零延迟）。
- 指标区：6 个 `Statistic`（`<div data-metric="...">` 包裹便于测试定位）：`runningCount`（运行中）、`queuedCount`（排队中）、`waitingCount`（等待人工）、`lostCount`（失联）、`failedCount`（失败）、`onlineBots`（在线 Bot，value 为 `"online/enabled"` 字符串）。
- 过滤 `Segmented`（外层 `data-testid="agent-workload-segmented"`，options value `'active' | 'running' | 'waiting' | 'exception' | 'all'`，label 分别为 `活跃执行`、`正在运行`、`等待人工`、`异常失败失联`、`全部记录`），默认 `'active'`。
- Bot 负载卡片行：`<div data-bot-load={b.profileId}>` 展示名称、在线/离线 Badge、`运行 X · 等待 Y · 排队 Z`；点击或选中不强制复杂交互（保持信息概览）。
- Run 列表：`<div data-workload-run={r.id}>` 展示中文状态 Badge、任务标题（`Button variant="link"` 调 `onOpenTask(r.taskId)`）、Bot 名、进度与 `lastMessage`；对活跃 Run 提供「接管」按钮（调 `control` `takeover` 传 `expectedVersion`，完成后刷新列表）。空列表显示文本「当前分类下没有执行 Run」。
- 错误统一 `<div role="alert">`，提供「刷新负载」按钮。

### `TaskBoardView` 集成
- 新增 `viewMode: 'board' | 'agent'` 状态（默认 `'board'`，因此既有看板测试零额外请求、无需改 mock）。
- 顶部「任务视图」按钮组后追加 `<Button text="Agent 正在执行" ...>`（外层 `<span data-testid="agent-view-tab">`）：激活时 variant `primary`，原三个视图按钮在 `viewMode === 'agent'` 时恢复 `default`；点击原业务按钮同时切回 `viewMode = 'board'`。
- `viewMode === 'agent'` 时渲染 `<AgentWorkloadPanel fetcher={fetcher} onOpenTask={...} />` 替代业务 `ProgressBreakdownCard` 与 Kanban/Grid 区块；点击 `onOpenTask(taskId)` 切回 `'board'`、`savedQuery` 置 `'all'`、`setSelectedId(taskId)` 并 `reload()` 打开该任务详情。

## 4. 测试与验证
- store + 路由测试：跨任务多 Bot 多状态聚合、过期 running 自动 sweep 为 lost 并计入 lostCount 而非 runningCount、Bot 不可见私有项目不出现在他人聚合中（不泄露任务标题）、`view` 参数过滤与服务端 `summary` 不受 view 影响、响应不含 `leaseToken`、非法 view 400。
- jsdom 测试：指标卡数值、Segmented 切换过滤卡片、点击任务标题回调 `onOpenTask`、接管按钮调用 control 并刷新。
- 全量测试/类型/模块构建/双端 build + 真实 Chrome E2E（制造运行中、等待反馈、租约过期失联多个 Run → 切「Agent 正在执行」视图看指标与过滤 → 点接管 → 点任务标题跳回详情 → 截图目检 → 清理）。
