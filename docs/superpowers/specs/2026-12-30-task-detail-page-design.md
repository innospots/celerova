# 任务详情独立页面与插件扩展设计

日期：2026-12-30
状态：已确认（自动模式按用户明确布局与约束直接实施；不执行 git 提交）

## 1. 目标与入口

- 任务详情使用独立新页面 `/tasks/detail?taskId=<id>`（壳 `sitemap.yaml` 注册 page `task-detail`，不进菜单；宿主 `apps/web-shell/src/shell/pages/task-detail.yaml` 渲染注册的 `TaskDetailPage` 组件）。
- `ProjectWorkbench` 中所有任务入口统一跳转到该新页面：
  - 概览「重点任务」标题按钮；
  - 列表：点击行标题单元格或行末原生打开按钮（`onRowOpen`）；点击「所属项目」链接仍只打开项目详情弹窗；
  - 泳道：`Kanban` 设置 `editorMode="external"`，`onSelectedCardChange` 跳转；卡片底部项目链接 `stopPropagation` 不触发跳转；
  - 甘特：`GanttChart.onTaskSelect` 跳转；
  - 日历：`CalendarBoard` 设置 `editorMode="external"`，`onEventSelect` 跳转（原 `none` 模式不会回调 `onEventSelect`）。

## 2. 三栏页面布局（参考原型截图，Operate 模式）

整体 `<section data-testid="task-detail-page" data-task-id={taskId}>`，三栏 grid（桌面 `300px minmax(0,1fr) 320px`，窄屏折叠单列），全部基础 UI 用 Pactor `Button/Card/Tag/Badge/Progress/Statistic/Select/Input/Textarea/Text/Flex/Empty/Message` 与原生 `Dialog/Drawer`（`@pactor-app/ui/ui`），错误统一 `Message variant="error"`。

- **左栏（`task-detail-left`）**：返回按钮（`history.back()` 或回 `/projects`）+ 宿主核心状态 `Tag`（`task-detail-core-status`）；项目圆形标识与可点击项目名（复用 `ProjectDetailDialog`）；大标题与编号/类型；3 个 `Statistic`（预估工时、子任务完成率、运行数）与 `Progress`（0–100）；「属性」卡（负责人、执行人、优先级、起止日期、更新时间，支持编辑保存 `PATCH expectedVersion`）；规则约束卡（状态机、交付审核、权限由核心流程保护）；宿主核心状态流转按钮（`task-detail-status-actions`，走 `/api/tasks/commands` 的 `task.move`）；插件左栏槽 `detail.sidebar.afterProperties`。
- **中栏（`task-detail-center`）**：标题 + 运行/核心状态徽标 + `Progress`；「目标」区（`task-detail-goal`，展示与编辑 `description`）；「步骤 / 执行计划」纵向步骤区（有子任务按子任务状态渲染并可点击子任务进入其详情；无子任务按生命周期 4 步渲染）；插件中间卡片槽 `detail.main.afterDescription`；「交付与审核」（核心 `TaskReviewPanel` + 宿主核心审核摘要 `task-detail-review-summary`）；插件中间卡槽 `detail.main.beforeArtifacts`；页签区（核心 `协作` = `TaskCollaborationPanel`、`运行记录` = `TaskRunsPanel`、`关联` = `TaskRelationsPanel`，加 `detail.tabs` 插件页签，标签取 `binding.label ?? binding.title ?? componentId`）。
- **右栏（`task-detail-right`）**：宿主核心权限与审核状态卡（`task-detail-governance`：只读/可编辑、最新审核状态，标注核心保护）；「动态 / Activity」时间线（`task-detail-activity`，彩色图标块 + 标题 + 操作者/时间，合并任务 `/activity` 与任务 `runs`；运行条目显示 Run ID，点击后切到中栏「运行记录」并设置 `focusRunId`）；插件右栏槽 `detail.right`；插件弹层/抽屉注册槽 `dialog.registry`。

## 3. 插件扩展契约与安全边界

- 在 `task-core` 的 `TASK_DETAIL_SLOTS` 增加 `'detail.right'`（同步更新原 6 槽白名单测试为 7 槽）。所有 `SlotOutlet` 显式传 `allowedSlots={[...TASK_DETAIL_SLOTS]}`。
- 复用 `SlotOutlet` 的 `contributionsForSlot`（排序、`when` 表达式、`binding`、错误边界 fallback、`slotComponents` 注册表）。
- 插件组件收到的 props：`{ ...c.binding, readOnly: c.readOnly ?? false, slotContext }`。
  - `slotContext` 由宿主固定生成，只含只读快照 `{ taskId, projectId, statusCategory, reviewStatus, readOnly, openModal, openDrawer }` 及关闭函数；不含任何修改核心状态/审核/权限的 setter，也不允许插件替换宿主插槽。
  - 核心状态（`task-detail-core-status`）、核心权限与审核（`task-detail-governance`、`task-detail-review-summary`）、核心交付面板由宿主直接渲染，不在任何 `SlotOutlet` 输出目录内，插件无法覆盖。
- `openModal(content: ReactNode, title?: string)` 打开受控 `Dialog`（`data-testid="task-detail-plugin-modal"`）；`openDrawer(content: ReactNode, title?: string)` 打开右侧 `Drawer direction="right"`（`data-testid="task-detail-plugin-drawer"`）。

## 4. ID 连接与 TaskRunsPanel 增量

- 评论/回复：沿用 `TaskCollaborationPanel` 的 `taskId` 请求路径与 `parentCommentId` 回复关联，根节点补 `data-task-id={taskId}`。
- 运行记录：沿用 `taskId` 查询 runs、`run.id` 查询 events；`TaskRunsPanel` 增加可选 `focusRunId?: string | null` 与 `onClearFocusRun?: () => void`：设置时只展示对应 Run、自动加载并展开其事件，顶部显示 `data-testid="runs-focus-run"` 关联提示与「查看全部运行」清除按钮；Run 卡片保留 `data-run-id`。

## 5. 测试与验证

- 单测（TDD 先 RED）：7 插槽白名单；`TaskDetailPage` 三栏核心区块、页签切换与评论/Run ID 关联聚焦、插件中间卡/右栏/页签/操作按钮/弹窗/抽屉渲染与只读快照不被覆盖、目标编辑与状态流转、错误走 Message toast；`ProjectWorkbench` 四种视图与概览点击任务跳转 URL（项目链接不跳转）。
- 全量 `pnpm test`、`pnpm typecheck`、`build:module`、`web-shell` `tsc` 与 `pnpm build`，重启 3000 后用真实 Chrome 点击验证新页面三栏与控制台零错误。
