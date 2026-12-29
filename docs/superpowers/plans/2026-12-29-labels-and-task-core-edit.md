# Labels & Task Core Field Edit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task inline. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 落地标签字典/多标签关联/标签筛选与分组、任务 JSON `labelIds`、看板卡片彩色标签与标签筛选/汇总，以及详情执行字段与标签编辑 UI（全 Pactor / Pactor Pro 组件）。

**Constraints:**
- 严禁 git 写操作；根新路由不导出 `runtime`；web-shell 用 `getShellHandlersForRequest` 与 `path.relative` 精确相对路径；TDD 先 RED 后 GREEN。
- 不改 `task-core` 包源码（标签过滤/分组在 `task-handlers.ts` 内做参数化 SQL 扩展）。
- `label-store.ts` 只用 type import `TaskTableRow`（运行时 import `organization-store`/`task-store`/`errors`，注意 `task-store` 不 import `label-store` 以免成环；`task-handlers` 可同时 import 两者无环）。

### Task 1: Migration v7 与迁移测试
- `migrations.ts` 加 v7 `label` 与 `task_label`；`tests/migrations-and-organization.test.ts` 版本改 `[1,2,3,4,5,6,7]`、count 7；新增 `tests/label-migration.test.ts`（两表存在、联合主键防重复关联）→ RED → GREEN。

### Task 2: `label-store.ts`
- `src/modules/store/label-store.ts`：
  - `createLabel(db, { workspaceId, actorId, name, colorToken? })`（非 guest 工作空间成员可建；LOWER 排重 `label_already_exists`；audit/outbox `label.created`）
  - `updateLabel(db, { workspaceId, labelId, actorId, expectedVersion, name?, colorToken?, lifecycle? })`（workspace owner/admin 或返回 403；404 `LabelNotFoundError` 加到 `errors.ts` 并映射 `toErrorResult` 404）
  - `listLabels(db, { workspaceId, includeArchived? }): Array<{ record: LabelRecord; taskCount: number }>`（taskCount 只统计未归档任务的关联数）
  - `getLabelRecordsByIds(db, workspaceId, ids): LabelRecord[]`（内部辅助，保证归属当前 workspace）
  - `labelToApi(entry)`（`{ id, labelId: id, name, label: name, colorToken, lifecycle, version, taskCount }`）
  - `getLabelIdsForTask(db, taskId): string[]` 与 `getLabelIdsForTasks(db, taskIds): Map<string, string[]>`
  - `setTaskLabelsInTransaction(db, { taskId, actorId, labelIds, expectedVersion }): { row: TaskTableRow; labels: LabelRecord[] }`（事务内 `getVisibleTaskContext` 404、`canEditProjectTasks` 403、版本校验 409、校验 labelIds 为数组且每个 id 属于该 workspace 且 active 或原已附着、替换 `task_label`、`task.version` +1、写 `activity` `task.updated` before/after labelIds 及 audit/outbox）
- Test `tests/label-store.test.ts` → RED → 实现 → GREEN。

### Task 3: `handleQuery` 标签过滤/分组 + 任务输出 `labelIds` + label handlers 与双端路由
- `src/modules/server/task-handlers.ts`：
  - `toApiRow(row, labelIds?)` 带 `...(labelIds !== undefined ? { labelIds } : {})`；`queryRows` 批量填充 `labelIds`；`handleGetTask`/`handleCreateTask`/`handleUpdateTask` 返回时带 `labelIds`（以及 `handleAddMilestoneTasks` 无需改）。
  - 导出或在内部实现 `extractLabelFilterAst(node, out: { sql: string; params: unknown[] }): FilterAstNode`（只在顶层/AND 分支提取 `fieldId === 'labelIds'` 的条件，遇到 OR 下 label 条件抛 `QueryPolicyError`；返回替换后的 AST）。
  - `handleQuery` 在 `try` 内先提取标签过滤、处理 `groupBy: ['labelIds']` 分支（组列表与 `spec.groupKey` 组内明细）。
- Create `src/modules/server/label-handlers.ts`（`createLabelHandlers({ db, actor })`：`handleListLabels`, `handleCreateLabel`, `handleUpdateLabel`, `handleGetTaskLabels`, `handleSetTaskLabels`）。
- Modify `default-handlers.ts`（`getLabelHandlersForActor`）、`apps/web-shell/src/backend/task-handlers.ts`（返回 `label`）。
- 6 个路由文件：`src/app/api/v1/labels/route.ts`、`[id]/route.ts`、`src/app/api/v1/tasks/[id]/labels/route.ts` 及 web-shell 对应 3 个（相对路径分别用 `../../../../backend/...`、`../../../../../backend/...`、`../../../../../../backend/...`，写前 node 校验）。
- Tests `tests/label-routes-and-query.test.ts` → RED → 实现 → GREEN（全量 `pnpm test` 跑通）。

### Task 4: 标签字典卡 + 看板/详情标签与执行字段编辑 UI
- Create `packages/task-app/src/frontend/components/LabelDictionaryCard.tsx`（`Card` title「标签字典」，新建名称 `Input ariaLabel="新标签名称"` + 颜色 `Segmented` + `Button`「新建标签」，列表 `data-label-row={id}` 内 `Tag` 名称与 `Button`「归档」/「恢复」，错误 `role="alert"`）。
- Modify `TaskFieldsSettings.tsx` 在末尾渲染 `<LabelDictionaryCard fetcher={fetcher} />`。
- Modify `TaskBoardView.tsx`：
  - 加载 `allLabels`，给 `<Kanban labels={kanbanLabelDefs}>` 传标签定义（`id/name/tone`）。
  - 工具栏加标签筛选 `Segmented`（`data-testid="label-filter-segmented"`，选项 `全部标签` + active 标签名）+ 「按标签汇总」`Button`（展开标签分组卡：调 `/api/tasks/query` `{ groupBy: ['labelIds'] }`，组按钮 `data-label-group={key}` 点击后设置标签筛选并收起汇总卡）。将 `extraFilter` 与选中标签过滤组合。
  - 详情区：把 `TaskDetailShell` 的 `properties` 改为只传 `statusCategory`（保留标题/状态显示）；新增「执行信息」编辑区（`data-testid="core-fields-editor"`）：4 个 `MetaFieldInput`（`priority` enum 中文选项、`ownerId` user、`assigneeId` user、`dueDate` date）+ `Button`「保存执行信息」（外层 `<span data-testid="save-core-fields">`）；新增「标签」编辑区（`data-testid="task-labels-editor"`）：active 标签 `Checkbox`（`label` 用标签名）+ 详情新标签 `Input ariaLabel="详情新标签名称"` + `Button`「新建并添加标签」（创建字典标签并立即 PUT 附加）+ `Button`「保存标签」（PUT `/api/v1/tasks/{id}/labels`）。
  - 新增 jsdom 测试 `packages/task-app/tests/label-editor-and-board.test.tsx`，并确认 `task-board-custom-fields.test.tsx` 通过（详情只读 properties 减少不影响现有自定义字段测试断言）。

### Task 5: 全量构建、备份迁移 v7 与 Chrome E2E
- 全量 `pnpm test`、根 `typecheck`+`build`、`task-app` `tsc`+`build:module`、`web-shell` `tsc`+`build`。
- 真实库备份迁移至 v7 校验、原库哈希不变。
- 隔离临时库 Chrome E2E：设置页创建两个彩色标签 → 详情勾选标签保存 + 详情快捷新建并添加标签 → 看板卡片显示彩色标签名 → 标签筛选 `Segmented` 过滤正确 → 「按标签汇总」卡片计数正确 → 执行信息修改优先级/负责人保存成功。清理全部临时产物。
