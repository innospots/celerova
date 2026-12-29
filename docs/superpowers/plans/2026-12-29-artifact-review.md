# Artifact & Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 spec `docs/superpowers/specs/2026-12-29-artifact-review-design.md` 实现交付版本与审核四态闭环、状态迁移守卫与 BFS 联动、消息通知、REST 双端接口和详情页 Pactor 面板。

**Global Constraints:**
- 严禁 git 写操作；根新路由不导出 `runtime`；web-shell 用 `getShellHandlersForRequest` + `path.relative` 精确相对路径；TDD 先 RED 后 GREEN。
- `review-store.ts` 运行时 import `sqlite-store`（`transitionTaskInTransaction`）与 `organization-store`/`task-store`/`notification-store`/`errors`/`presets`？注意循环依赖：`sqlite-store` 不得运行时 import `review-store`（守卫 SQL 直接内联写在 `transitionTaskInTransaction` 里查 `review` 表，避免任何 import 环）。`review-store` 需要状态方案 scheme：接口入参传 `schemeForType` 或把 `schemesByType` 作为参数/依赖传入函数（避免 import server presets？`review-store` import `./presets`? presets 在 server 层 — 把 scheme 作为参数 `scheme: StatusSchemeDefinition` 传入 store 函数（submitReview 传任务 typeId 对应 scheme，由 handler 传入 `schemeForType`），store 保持纯数据层不依赖 server presets）。`task-store.ts` 的 `createTaskInTransaction` 不受影响。

### Task 1: Migration v9 与错误类
- `migrations.ts` v9 建 `artifact`（`UNIQUE(task_id, artifact_version)`）与 `review`（部分唯一索引 `idx_review_pending_unique ON review(task_id) WHERE status = 'pending'`）两表。
- `tests/migrations-and-organization.test.ts` 版本改 `[1..9]`、count 9；新增 `tests/review-migration.test.ts`（两表存在、同任务第二个 pending 抛 UNIQUE 约束、历史 approved/changes_requested 多行允许）→ RED → GREEN。
- `errors.ts` 加 `ReviewNotFoundError`；`task-handlers.ts` `toErrorResult` 映射 404；`TaskCollaborationPanel` 的 `ACTIVITY_LABELS` 补交付/审核三类中文标签。

### Task 2: `review-store.ts` 与状态守卫
- `sqlite-store.ts`：`TransitionTxInput` 加 `skipReviewGuard?: boolean`；在 `canTransition` 通过后检查 `targetCategory === 'done' && !input.skipReviewGuard` 时是否存在 `review` 表该 task `status = 'pending'` 行，存在抛 `GuardRejectedError('artifact_review_pending')`。
- `src/modules/store/review-store.ts`：
  - 导出 `REVIEW_STATUSES` / 类型、`findStatusPath(scheme, fromStatusId, targetStatusId)`。
  - `createArtifactVersionInTransaction(db, input)`（纯 SQL 无嵌套事务问题，供独立调用与组合事务复用）与导出包装 `createArtifactVersion`（如需要单独函数）。统一提供：
    - `createArtifactInTx(db, { workspaceId, taskId, actorId, title?, summary?, links?, runId? })`（内部在事务中调用安全——better-sqlite3 savepoint 嵌套可用，直接各导出函数用 `db.transaction` 包裹亦可）
    - `submitReviewInTx(db, { workspaceId, taskId, actorId, artifactId?, reviewerId?, criteria?, scheme, schemeForType })`（`schemeForType: (typeId: string) => StatusSchemeDefinition` 供解析 BFS 方案；从 task row `type_id` 取对应 scheme）
    - `createAndSubmitReviewInTx` 不需要单独函数：组合在一个导出 `submitArtifactAndReviewInTransaction(db, { ..., submitForReview: boolean })` 或 handler 在同一个 `db.transaction` 里依次调用两个 `InTx` 内部函数——推荐 store 导出顶层事务入口：
      - `createArtifactOnly(db, input): { artifact: ArtifactRecord }`
      - `submitReviewForTask(db, input): { review: ReviewRecord; artifact: ArtifactRecord; row: TaskTableRow }`（内部事务：create review + 状态 BFS 推进）
      - `createArtifactAndOptionallyReview(db, input & { submitForReview?: boolean; reviewerId?; criteria? }): { artifact, review: ReviewRecord | null, row: TaskTableRow }`（内部一个 `db.transaction`，在事务内做权限/URL 校验 + 建 artifact（含 pending 自动 withdrawn）+ 可选 submitReview 内联逻辑，无嵌套层级问题更清晰）。
      - `listArtifactsForTask(db, { taskId, actorId }): ArtifactRecord[]`（含读权限校验）
      - `listReviewsForTask(db, { taskId, actorId }): Array<ReviewRecord & { artifact: ArtifactRecord | null }>`（或 handler 组装嵌套 JSON）
      - `decideReview(db, { workspaceId, taskId, reviewId, actorId, decision, reviewNote?, expectedVersion, schemeForType }): { review: ReviewRecord; artifact: ArtifactRecord; row: TaskTableRow }`
  - `ReviewRecord` camelCase 字段 + 导出 `reviewToApi(review, artifact, nameMap?)` 与 `artifactToApi(artifact)` 序列化辅助（供 handler 复用；nameMap 由 handler 批量查 principal name）。
- Test `tests/review-store.test.ts`（按 spec 5.2 场景全覆盖）→ RED → 实现 → GREEN。

### Task 3: Review handlers、工厂与双端路由
- `src/modules/server/review-handlers.ts`：`createReviewHandlers({ db, actor, schemeForType })`（`schemeForType` 缺省内部用 `schemeForTypeFromPresets`——handler 在 server 层可直接 import `DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE` 构造默认 `schemeForType = typeId => PRESET_SCHEMES_BY_TYPE[typeId] ?? DEFAULT_SCHEME`，store 纯传参）。方法：`handleListArtifacts(taskId)`、`handleCreateArtifact(taskId, body)`、`handleListReviews(taskId)`、`handleSubmitReview(taskId, body)`、`handleDecideReview(taskId, reviewId, body)`（decision 映射 body.decision，body.action 不兼容不暴露；`expectedVersion` 必填数字）。返回 `task` 用 `toApiRow(row, getLabelIdsForTask(db, row.id))`。
- 工厂 `getReviewHandlersForActor` 加 `default-handlers.ts`；shell bundle 加 `review: getReviewHandlersForActor(resolved.actorId)`。
- 6 个路由（根 3 + shell 3，shell 相对路径先用 `node path.relative` 算）：
  - `api/v1/tasks/[id]/artifacts/route.ts`（GET/POST）
  - `api/v1/tasks/[id]/reviews/route.ts`（GET/POST）
  - `api/v1/tasks/[id]/reviews/[reviewId]/route.ts`（PATCH）
- Test `tests/review-routes.test.ts`（含伪造 `skipReviewGuard` body 无效测试、跨权限与 404、web-shell 401/200）→ RED → GREEN。

### Task 4: `TaskReviewPanel` UI 与详情挂载
- Create `packages/task-app/src/frontend/components/TaskReviewPanel.tsx`（Pactor 组件；props `{ taskId, fetcher?, onTaskChanged? }`；挂载时加载 `/artifacts`、`/reviews`、`/api/v1/members`）。注意组件内部写操作后调 `onTaskChanged` 触发父组件 `reload()`——由于父组件 reload 会更新任务 version 并保留 `selected`（`tasks.find`），`key={selected.id}` 不变化因此面板内状态不丢，面板自身操作完成后自己 `await loadAll()` 刷新审核/交付数据。
- Modify `TaskBoardView.tsx` 在 `detail-custom-fields` 之后（或 `core-fields-editor` 之后合适位置，放在自定义属性后、`TaskCollaborationPanel` 前）挂载 `<TaskReviewPanel key={selected.id} taskId={selected.id} fetcher={fetcher} onTaskChanged={() => void reload()} />`。现有测试 mock fetcher 若遇到面板新请求 `/api/v1/tasks/{id}/artifacts` 与 `/reviews` 抛错，面板内部 `.catch` 捕获写入自身 error 状态不能抛出未处理拒绝，也不能影响现有测试断言（检查 `task-board-custom-fields` / `label-editor-and-board` 中 `getByRole('alert')` 无全局多匹配依赖 —— 这些测试用的是 `findByText` notice 文本，安全；同样给旧测试 mock 补这两个 GET 返回空数组更干净）。
- Test `packages/task-app/tests/task-review-panel.test.tsx` → RED → 实现 → GREEN。

### Task 5: 全量构建、备份迁移 v9 与 Chrome E2E
- `pnpm test`、根 `typecheck`+`build`、`task-app` `tsc`+`build:module`、`web-shell` `tsc`+`build`。
- 真实 `.data` 备份迁移至 v9 哈希校验。
- 隔离临时库 Chrome E2E：在详情面板提交交付（填链接/说明）并勾选同时提审 → 任务进入待审核、直接 API task.move 到 done 返回 422（伪造 skipReviewGuard 也 422）→ 非审核人操作被拒 → 以指定审核人或授权身份通过/退回（退回缺意见报错→填意见成功退回）→ 重交新版本使旧 pending withdrawn → 新审核通过后任务到 done 列且锁定交付版本号正确 → 消息中心出现待审与结果通知 → 截图目检并清理全部临时产物。
