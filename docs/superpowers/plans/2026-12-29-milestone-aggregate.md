# Milestone Aggregate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 实现 SQLite v4 里程碑表与显式归集、生命周期与验收快照、汇总健康度指标、REST API 与 `/milestones` 真实 UI 页面。

**Architecture:** `milestone-store.ts` 承载事务与口径计算，`milestone-handlers.ts` 负责鉴权与错误映射（复用 `task-handlers` 的 `toErrorResult` 与 `toApiRow`），根与 web-shell 双挂载 `/api/v1/milestones` 路由，`MilestonesView` 注册在 `task-app` client extensions 并由 `shell/pages/milestones.yaml` 引用。

**Tech Stack:** better-sqlite3、Next.js 16 Route Handlers、React 19、Vitest（node + jsdom）、Playwright（浏览器冒烟）。

## Global Constraints

- 严禁任何 git 写操作；保留既有未提交/未跟踪改动；根 `src/app/api/**` 路由不得导出 `runtime`/`revalidate`；根动态路由 `context.params: Promise<...>`。
- web-shell 路由使用 `getShellHandlersForRequest(request)`（带 cookie session 鉴权）并以相对路径 import `../../../../backend/task-handlers`（按目录深度计算 `../` 层数）。
- TDD：先写测试看 RED 再实现看 GREEN。
- `MilestoneNotFoundError` 加到 `src/modules/store/errors.ts` 并在 `task-handlers.ts` 的 `toErrorResult` 映射 404 `{ error: 'not_found' }`；导出 `task-handlers.ts` 的 `toApiRow` 供里程碑任务列表复用。

### Task 1: Migration v4 与 MilestoneNotFoundError

**Files:** `src/modules/store/migrations.ts`、`src/modules/store/errors.ts`、Test `tests/migrations-and-organization.test.ts`（或新 `tests/milestone-migrations.test.ts` 避免改旧断言冲突——更新旧测试 `[1,2,3]`→`[1,2,3,4]` 与 count `4`）

- [x] Step 1: 更新旧迁移测试预期 `[1,2,3,4]`、count 4，并新增 v4 测试：`milestone`/`milestone_task` 表存在；`task_id` 只能有一个 `relation_role='primary'` 的关联（插入第二个 primary 抛 UNIQUE 约束错误）；重复 `runTaskMigrations` 幂等。
- [x] Step 2: 跑测试确认 RED。
- [x] Step 3: 实现 `migrateToV4`（表结构按 spec，含 `idx_milestone_ws_project`、`idx_milestone_task_task`、部分唯一索引 `idx_milestone_task_primary ON milestone_task(task_id) WHERE relation_role = 'primary'`）和 `MilestoneNotFoundError`；更新 `toErrorResult` 与导出 `toApiRow`（本任务仅先加错误类与 `toApiRow` 导出，测试通过即可）。
- [x] Step 4: 测试 GREEN。

### Task 2: 里程碑 store（CRUD、归集、生命周期守卫、快照、汇总与健康度）

**Files:** Create `src/modules/store/milestone-store.ts`、Test `tests/milestone-store.test.ts`

**Interfaces (Produces):**
- `MILESTONE_LIFECYCLES = ['not_started','active','pending_acceptance','achieved','canceled'] as const`，`type MilestoneLifecycle`
- `interface MilestoneRecord { id, workspaceId, projectId, title, goal, ownerId: string|null, targetDay: string|null, lifecycle: MilestoneLifecycle, acceptanceCriteria, acceptanceMode: 'manual'|'auto', membershipMode: 'explicit', acceptanceVersion, acceptanceSnapshot: Record<string, unknown>|null, version, createdBy, createdAt, updatedAt, archivedAt: string|null }`
- `createMilestone(db, { workspaceId, projectId, actorId, title, goal?, targetDay?, ownerId?, acceptanceCriteria?, acceptanceMode?, taskIds? }): MilestoneRecord`（权限 `canEditProjectTasks`；初始 `taskIds` 同事务校验并链接）
- `updateMilestone(db, { milestoneId, actorId, expectedVersion, title?, goal?, targetDay?, ownerId?, acceptanceCriteria?, acceptanceMode?, lifecycle? }): MilestoneRecord`
- `archiveMilestone(db, { milestoneId, actorId, expectedVersion }): MilestoneRecord`（软归档）
- `addTasksToMilestone(db, { milestoneId, actorId, expectedVersion, taskIds?, primary?, newTasks?: Array<{title:string}>, defaultTaskScheme }): { record: MilestoneRecord; linkedTaskIds: string[] }`（同事务创建快速任务 + 归集，统一一次 version+1）
- `updateMilestoneTaskLink(db, { milestoneId, taskId, actorId, expectedVersion, primary?, required?, exempted?, exemptReason? }): MilestoneRecord`
- `removeTaskFromMilestone(db, { milestoneId, taskId, actorId, expectedVersion }): MilestoneRecord`
- `getMilestoneRecord(db, milestoneId): MilestoneRecord | null`
- `listVisibleMilestones(db, { workspaceId, actorId, projectId?, includeArchived? }): MilestoneRecord[]`（只含项目可见且 `project.status === 'active'` 的里程碑）
- `listMilestoneTasks(db, milestoneId, opts?: { category?: string }): TaskTableRow[]`（只返回未归档任务行）
- `computeMilestoneSummary(db, milestoneId, todayDay?: string): { totalCount, effectiveTotal, completedCount, completionRate, byCategory, overdueCount, unscheduledCount, unexemptedCanceledCount, remainingRequiredCount, estimatedCount, unestimatedCount, estimateSum }`（导出 `computeMilestoneHealth(record, summary, todayDay)` → `{ level, reasons, isTargetOverdue }`）

- [x] Step 1: 写 `tests/milestone-store.test.ts` 覆盖：跨项目任务拒绝、设主里程碑自动替换旧主归属、取消必需任务未豁免进分母且阻塞达成、显式豁免后出分母、`exempt_reason` 必填、达成写快照并锁集合、重开递增 acceptanceVersion 解锁、auto 模式全部必需任务完成后自动达成、汇总各指标与 `completionRate` 空集为 `null`、viewer 不能写。
- [x] Step 2: 跑测试确认 RED。
- [x] Step 3: 实现 `milestone-store.ts`（所有写操作包在 `db.transaction` 内，更新 `milestone.version = version + 1`，写 `audit_event` 与 `outbox`，生命周期成员变更更新 `updated_at`）。快速任务创建使用 `createTaskInTransaction`（`scheme` 由 handler 传 `DEFAULT_SCHEME` 作为 `defaultTaskScheme` 参数传入 store）。
- [x] Step 4: 确认 GREEN。

### Task 3: 里程碑 handlers 与根/web-shell REST 路由

**Files:**
- Create: `src/modules/server/milestone-handlers.ts`
- Modify: `src/modules/server/default-handlers.ts`（`getMilestoneHandlersForActor`）、`apps/web-shell/src/backend/task-handlers.ts`（`getShellHandlersForRequest` 返回 `milestone`）
- Create 路由（根无 `runtime` 导出；web-shell 相对路径引用）：
  - `src/app/api/v1/milestones/route.ts` + `apps/web-shell/src/app/api/v1/milestones/route.ts`
  - `src/app/api/v1/milestones/[id]/route.ts` + `apps/web-shell/src/app/api/v1/milestones/[id]/route.ts`
  - `src/app/api/v1/milestones/[id]/tasks/route.ts` + `apps/web-shell/src/app/api/v1/milestones/[id]/tasks/route.ts`（`POST` 也接受可选 `expectedVersion`？Task 3 定稿：`POST` 链接要求 `expectedVersion`，创建里程碑已给 `version`，UI 每次操作前都有最新 version）
  - `src/app/api/v1/milestones/[id]/tasks/[taskId]/route.ts` + `apps/web-shell/src/app/api/v1/milestones/[id]/tasks/[taskId]/route.ts`
- Test: `tests/milestone-routes.test.ts`

- [x] Step 1: 写失败路由测试（根默认 actor 与 admin cookie `u-1` 闭环：建项目/里程碑 → 建任务并加入里程碑 → 汇总完成率 → 移出任务不删任务本身 → 达成守卫 422 → 完成必需任务后达成 200 → 锁集合 422 → 重开 200；web-shell 无 cookie 401，带 admin cookie 200）。
- [x] Step 2: 确认 RED。
- [x] Step 3: 实现 `milestone-handlers.ts`（`authError` 校验 principal active + workspace membership；`handleListMilestones` 聚合 `summary`/`health` 放进每个 milestone JSON；`handleGetMilestone`；`handleCreateMilestone`；`handleUpdateMilestone`；`handleArchiveMilestone`；`handleListMilestoneTasks` 返回 `{ rows: rows.map(toApiRow), rowCount: rows.length, milestone }`；`handleAddMilestoneTasks`；`handleUpdateMilestoneTask`；`handleRemoveMilestoneTask`）。
- [x] Step 4: 路由测试与全量 `pnpm test` GREEN。

### Task 4: `MilestonesView` UI 组件与 `/milestones` 页面接入

**Files:**
- Create: `packages/task-app/src/frontend/components/MilestonesView.tsx`
- Modify: `packages/task-app/module/client.ts`（注册 `MilestonesView`）、`apps/web-shell/src/shell/pages/milestones.yaml`（body 改为 `type: MilestonesView`）
- Test: `packages/task-app/tests/milestones-view.test.tsx`（jsdom）

**Interfaces & 测试选择器:**
- `export function MilestonesView(props?: { fetcher?: FieldsFetcher })`
- 容器 `data-testid="milestones-view"`；新建按钮 `data-testid="open-create-milestone"`、创建面板 `data-testid="create-milestone-panel"`、输入 `aria-label="里程碑名称"`、项目 `aria-label="里程碑项目"`、目标日期 `aria-label="里程碑目标日期"`、提交按钮 `创建里程碑`。
- 里程碑卡片行 `data-milestone-row={id}`（含标题、健康度文本、完成率文本），点行标题按钮选择详情；操作按钮 `aria-label={`编辑里程碑 ${title}`}` / `aria-label={`归档里程碑 ${title}`}`。
- 详情面板 `data-testid="milestone-detail"`：生命周期操作按钮（如 `确认达成`、`重开` 等文本按钮），成员列表 `data-milestone-task={taskId}`，快速建任务输入 `aria-label="里程碑内新建任务标题"` 和按钮 `快速创建并加入`，候选项目任务区 `aria-label={`选择任务 ${title}`}` 复选框 + 按钮 `加入选中任务`，移除按钮 `aria-label={`移出任务 ${title}`}`，豁免按钮 `aria-label={`豁免任务 ${title}`}`（点击后用内联 input 或直接调默认 reason？为保持 UI 简单可靠：点击 `豁免` 展开该行的豁免原因输入框 + `确认豁免` 按钮提交；测试可直接走主归属/移出/快速建/达成流程）。
- 组件通过 `fetcher` 注入请求（默认 global fetch）；错误统一在 `role="alert"` 展示后端 `reason`。

- [x] Step 1: 写失败组件测试（mock fetcher：列表渲染里程碑与汇总文本；创建表单提交 POST `/api/v1/milestones`；详情打开后加载 `/tasks` 列表、勾选候选任务加入调 POST `/tasks` 并带 `expectedVersion`、快速创建调 `newTasks`、点击 `确认达成` 调 PATCH `lifecycle: 'achieved'`；服务端 422 时展示 reason）。
- [x] Step 2: 确认 RED。
- [x] Step 3: 实现 `MilestonesView.tsx` 并接入 client 与 YAML（UI 保持与 `TaskFieldsSettings` 一致的卡片/表格/原生 select/input + 状态徽标内联样式风格，文案中文）。
- [x] Step 4: 确认组件测试 GREEN。

### Task 5: 构建装配、真实库备份迁移与浏览器 E2E 验证

- [x] Step 1: 根 `pnpm test`、`pnpm typecheck`、`cd packages/task-app && pnpm exec tsc --noEmit -p tsconfig.json && pnpm build:module`、根 `pnpm build`。
- [x] Step 2: `cd apps/web-shell && pnpm build`（含 assemble + validate + next build）与 `pnpm exec tsc --noEmit`。
- [x] Step 3: 备份真实 `.data/tasks.sqlite` 到临时文件验证迁移版本到 4、7 条种子保留、原库哈希不变（临时 vitest 跑完删除）。
- [x] Step 4: 隔离临时 `TASK_DB_PATH` 起 `web-shell` 生产服务（或 dev），用 `playwright-cli` + Chrome 做 `/milestones` 真实 UI 闭环（登录 → 页面创建里程碑 → 快速创建任务并归集 → 修改任务状态或从候选加入 → 达成与汇总显示验证），截图检查视觉效果。结束后关闭浏览器、停服务、删临时文件和 `.playwright-cli`。
- [x] Step 5: 勾选计划复选框并汇报。
