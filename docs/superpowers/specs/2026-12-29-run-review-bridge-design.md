# Run 执行产物与交付审核联动设计

**Goal:** 按产品设计文档图 16 与场景 [887]（“成果进入审核 → 审核退回 → Agent 重新执行提交新版本 → 通过后完成任务”）及 [121]/[589]（Bot 交付由人类审核，Bot 不能自审），打通 Agent Run 与现有 Artifact/Review 的闭环，全程 SQLite，不破坏既有接口默认行为。

## 1. 数据模型
无需新 Migration：v9 已建 `artifact.run_id` 与 `review.run_id`。`schema_migration` 维持 `[1..11]`。

## 2. Run 汇报携带交付并送审（`reportRunStatus`）
- 新增可选入参：`artifact?: { title?: string; summary?: string; links?: unknown }`、`submitForReview?: boolean`、`reviewerId?: string`、`criteria?: string`、`schemeForType?: (typeId: string) => StatusSchemeDefinition`（handler 必传 `PRESET_SCHEMES_BY_TYPE[t] ?? DEFAULT_SCHEME`）。
- 触发规则（仅有效租约、非 stale、非 expired 且目标 `status === 'succeeded'` 时处理交付）：
  - 传了 `artifact` 对象：`submitForReview` 缺省为 `true`（默认建交付并送审），显式传 `false` 则只创建交付版本不送审、不改任务业务状态。
  - 未传 `artifact` 但显式 `submitForReview === true`：用 Run `lastMessage` 作 summary、任务标题作 title 建交付并送审。
  - 两者都未传：保持旧行为（仅更新 Run 与发反馈通知，不建 Artifact、不改任务状态）。
- 在 `reportRunStatus` 同一事务内复用 `createArtifactVersion`：
  - 扩展 `createArtifactVersion`/`insertArtifactInternal` 支持内部可选 `submittedByOverride?: string` 与 `nowIso?: string`（公开 `handleCreateArtifact` **不透传** `submittedByOverride`，防止伪造提交人绕过自审校验）。
  - 传入 `actorId`（HTTP 调用者，校验 `assertCanContribute`）与 `submittedByOverride: run.bot_principal_id`（`artifact.submitted_by` 记为 Bot，从而任何人类审核者都不会误触 `self_review_forbidden`，天然符合“Bot 产出、人类审核”）。
  - `createArtifactVersion` 增加 `runId` 归属校验：`runId` 非空时必须存在于 `run` 表且 `task_id` 等于当前任务，否则抛 `ValidationError('invalid_run_id')`。
  - 若送审（`submitForReview: true`），复用 `submitReviewInternal` 的原子逻辑：校验 `reviewerId`（若指定则须能读项目、非提交人 Bot）、写 `review`（`run_id` 透传自 artifact）、发 `review` 待审核通知、沿合法状态边把任务推进到 `review` 类别。
  - 送审参数校验失败（如 reviewer 无效）→ **整个 report 事务回滚**（Run 保持 `running`、无残留 Artifact），抛对应错误码。
  - 成功后写一条 `is_stale=0`、`type: 'artifact'` 的 RunEvent（记录 `artifactId, reviewId, artifactVersion`，不额外 bump Run version；report 本身已 bump 过一次）。
  - `reportRunStatus` 返回值增加 `artifact?: ArtifactRecord`、`review?: ReviewRecord | null`、`taskRow?: TaskTableRow`。`handleReportRun` 正常非 stale 响应体在 `artifact` 存在时附带 `artifact: artifactToApi(...)`、`review: review ? reviewToApi(...) : null`、`task: toApiRow(taskRow, ...)`。

## 3. 审核结果回写 Run 与通知人类触发者（`decideReview`）
在 `decideReview` 事务末尾（原 `artifact.submittedBy` 通知逻辑保留不变）：
- 若 `reviewRow.run_id`（或 `artifact.runId`）存在且查到关联 `run` 行：
  - 写一条 `run_event`：`type: 'review'`、`level: decision === 'changes_requested' ? 'warning' : 'info'`、`is_stale = 0`，message 分别为 `'审核通过：交付 vN 已通过，任务已完成'` / `'审核退回：交付 vN 需修改：意见'` / `'送审已撤回：交付 vN'`，`payload: { reviewId, decision, artifactVersion }`。
  - 选人类收件人：`run.triggered_by`（若其 `principal.kind === 'user'` 且 active），否则任务 `owner_id`（若 human）。若该收件人存在且不等于 `input.actorId`（审核人本人不重复收），发 `kind: 'feedback'` 通知，标题 `'Bot 交付审核通过：<任务标题>'` / `'Bot 交付被退回修改：<任务标题>'`，body 附意见，`dedupeKey: 'review-result-run:<reviewId>'`（与给 Bot 的通知分开）。

## 4. 审核退回允许重试已 succeeded 的 Run（`controlRun` `retry`）
- `failed/lost/canceled` 规则不变；新增允许 `current.status === 'succeeded'` 当且仅当该 Run 最新一条 `review`（`run_id = current.id ORDER BY created_at DESC, rowid DESC LIMIT 1`）`status === 'changes_requested'`。
- 其余照旧：未超 `maxAttempts`、任务无其他 active Run → `status='queued', attempt+1`、清租约与进度，保留全部历史 Artifact/Review/RunEvent。

## 5. UI `TaskRunsPanel` 增强（Pactor 组件）
- `loadAll` 额外拉取 `GET /api/v1/tasks/${taskId}/reviews`（失败容错为空数组），按 `runId` 取每个 Run 最新一条审核单。
- Run 卡片显示审核状态 `Tag`：pending `待审核`(warning)、approved `审核通过`(success)、changes_requested `审核退回`(error)。
- `queued` Run 卡片新增「模拟交付并送审」按钮：真实串行 claim → heartbeat → events → report（`status: 'succeeded'`，带 `artifact: { title: 'Bot 模拟交付（第 N 次）', summary: '本地模拟交付说明，请审核验收', links: ['/tasks/board'] }, submitForReview: true`），成功后刷新列表提示 `'交付已提交并送审，请审核验收'`。原「模拟执行一次」（不送审、任务状态不变）保留。
- 「重试」按钮显示条件扩展：原终态条件之外，`r.status === 'succeeded'` 且最新审核为 `changes_requested` 且 `attempt < maxAttempts` 时也显示。

## 6. 测试与验证
- store/路由新测试覆盖上述全部规则与事务回滚、权限不透传、跨任务 runId 拦截、退回重试闭环。
- jsdom 扩展 `task-runs-panel.test.tsx` 覆盖新按钮请求体、审核 Tag 与退回重试显示。
- 全量测试、tsc、`build:module`、双端 `next build`、真实库哈希校验、隔离临时库 Chrome E2E（送审 → 详情交付审核面板退回 → Run 重试再送审 → 审核通过 → 任务变已完成 → 截图目检 → 清理）。
