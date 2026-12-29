# 交付物（Artifact）与审核（Review）闭环设计

**Goal:** 按文档 4.2（Artifact/Review）、4.4.2 与 6.1 落地交付版本管理（重交版本递增、审核锁定交付版本）、审核四态（`pending`/`approved`/`changes_requested`/`withdrawn`）、独立验收与人工限制、与任务状态方案的合法迁移联动及消息通知。默认无待审审核单的任务保持原有状态流转不变；存在 `pending` 审核单时禁止绕过审核直接进 `done`。

## 1. 数据模型（Migration v9）

- `artifact`（交付版本表）：`id` PK（`art_<16hex>`）、`workspace_id`、`task_id`、`artifact_version`（每任务从 1 单调递增，取同事务 `MAX(artifact_version)+1`）、`title`（交付标题）、`summary`（交付说明/自检文本 Markdown）、`links_json`（交付链接字符串数组，默认 `'[]'`）、`run_id`（关联执行会话可空）、`submitted_by`（提交者）、`created_at`，`UNIQUE(task_id, artifact_version)`，索引 `(task_id, artifact_version)`。
- `review`（审核单表）：`id` PK（`rev_<16hex>`）、`workspace_id`、`task_id`、`artifact_id`（锁定具体交付版本行 ID）、`artifact_version`（锁定版本号）、`run_id`（可空）、`criteria`（验收标准说明）、`reviewer_id`（指定审核人，可空表示项目内有审核权限成员均可审）、`status`（`'pending'|'approved'|'changes_requested'|'withdrawn'`）、`decision`（`'approved'|'changes_requested'|NULL`）、`review_note`（审核意见）、`decided_by`、`created_by`（发起人）、`created_at`、`updated_at`、`decided_at`（可空）、`version`（默认 1）。
- 部分唯一索引 `idx_review_pending_unique ON review(task_id) WHERE status = 'pending'`：数据库层保证同一任务最多一张待审核单（防并发重复提审）。普通索引 `(task_id, created_at)`、`(reviewer_id, status)`。

## 2. 核心规则（`review-store.ts`）

- **权限基础**：所有接口先要求任务对 actor 可见（`getVisibleTaskContext` 非空，已归档任务不可操作返回 404）。
- **创建交付版本**（`createArtifactVersion(db, { workspaceId, taskId, actorId, title?, summary?, links?, runId? })`）：
  - 写权限：`canEditProjectTasks` **或** actor 是该任务的 `owner_id`/`assignee_id`（允许被分配的执行者即使不是项目 editor 也能提交成果；项目 viewer 非负责人/执行者拒绝 403）。
  - `title` 缺省取任务标题；`summary` 可选字符串；`links` 数组每项必须为合法 URL 字符串（`http://`/`https://` 开头或以 `/` 开头的站内路径，其他抛 `invalid_artifact_link` 400）；`runId` 可选字符串。
  - 计算 `artifact_version = MAX(artifact_version)+1` 插入版本行；若该任务当前存在 `status = 'pending'` 的审核单，**同事务把旧待审单转为 `withdrawn`**（`decision = NULL`、`review_note` 追加或保持并记录原因 `交付版本已更新撤回重审`、`updated_at` 更新、`version+1`——重交新版本后旧版本送审自动撤回，必须对新版本提审）；写 activity（kind `artifact.submitted`，payload `{ artifactId, artifactVersion, title }`）与 audit/outbox。
- **提交审核（创建 pending Review）**（`submitReviewInTransaction(db, { workspaceId, taskId, actorId, artifactId?, reviewerId?, criteria? })`）：
  - 权限：同创建交付版本（项目 editor/owner/admin 或任务负责人/执行者）。
  - `artifactId` 未传时默认取任务**最新交付版本**；若任务无任何交付版本抛 `ValidationError('artifact_required')` 400。指定的 artifact 必须属于该任务且属于本 workspace（否则 `artifact_not_found` 404 或 `ValidationError('invalid_artifact')` 400——用 `ValidationError('invalid_artifact')` 400 明确参数错误）。
  - 若已有 pending 审核单：抛 `GuardRejectedError('review_already_pending')` 422。
  - `reviewerId` 指定时：必须是 workspace active 成员且 `canReadProject`（否则 `ValidationError('invalid_reviewer')` 400），且**不能等于本次交付提交人 `artifact.submitted_by`**（防自审抛 `ValidationError('reviewer_cannot_be_submitter')` 400）。若指定 reviewer 的 principal kind 为 `'bot'`，也允许指定但决定时禁止 Bot 操作；或更早在创建时就允许记录指定（决定时校验人工）。
  - 插入 review 行（status `'pending'`，锁定该 artifact 的 id 与 version，`criteria` 默认 `''`），写 activity `review.submitted` 与 audit/outbox。
  - **审核人通知**：若指定 `reviewerId` 用 `emitNotification` 发 `kind: 'review'`，`dedupeKey: 'review-assign:' + reviewId`，`title: '交付待审核：' + task.title`（给指定审核人专属待审消息）；未指定时给任务 `owner_id`（若非 actor 本人）发同类 review 通知（`dedupeKey: 'review-owner:' + reviewId`）。
  - **任务状态联动到 review 类别**：用 `findStatusPath(scheme, currentStatusId, targetReviewStatusId)` BFS 找最短合法迁移路径（基于 `scheme.transitions` 中 `enabled !== false` 的边，目标为 scheme 中首个 enabled `category === 'review'` 的状态）；若存在路径且非空则逐步调用 `transitionTaskInTransaction`（传 `skipReviewGuard: true`，每步更新 expectedVersion，scheme 用该任务 typeId 对应方案）推进到待审核状态。若方案无 review 类别状态或无路径，则不强制迁移（任务状态与审核状态保持分离，审核单仍成功建立）。
- **审核决定 `decideReviewInTransaction(db, { workspaceId, taskId, reviewId, actorId, decision, reviewNote?, expectedVersion })`**：
  - `decision` ∈ `'approved' | 'changes_requested' | 'withdrawn'`，否则 `ValidationError('invalid_review_decision')` 400。
  - 读取 review 且校验属于该 task 与 workspace（否则 404 `ReviewNotFoundError`）；若 `review.status !== 'pending'` 抛 `GuardRejectedError('review_already_decided')` 422。
  - **`withdrawn`（撤回送审）**：仅送审发起人（`review.created_by`）或 `canManageProject`（项目管理员/负责人）可撤回（否则 403 `PermissionDeniedError`）；更新 `status: 'withdrawn'`, `decision: NULL`, `version+1`，写 activity/audit。
  - **`approved` 或 `changes_requested`（人工审核决定）**：
    - **人工限制**：查 actor 的 `principal.kind`，若 `kind === 'bot'`（或 actor kind 非 `'user'` 且非 null 的系统/其他？严格 `'bot'` 拒绝）抛 `PermissionDeniedError('human_review_required')` 403。
    - **指定审核人**：若 `review.reviewer_id` 非空，要求 `actorId === review.reviewer_id`（否则 403 `PermissionDeniedError('not_assigned_reviewer')`）。若 `review.reviewer_id` 为空（未指定审核人）：要求 `canEditProjectTasks(db, project, actorId)` 且 **`actorId !== artifact.submitted_by`**（未指定审核人时项目编辑者可以审，但交付提交人自己不能自审；若指定了 reviewer 同样校验 `actorId !== artifact.submitted_by`——创建时已校验一次这里再兜底）→ 不满足抛 `PermissionDeniedError('review_forbidden')` / 自审 `PermissionDeniedError('self_review_forbidden')`。
    - **乐观锁**：`review.version !== expectedVersion` 抛 `VersionConflictError`（409）。
    - `changes_requested`：`reviewNote` trim 后必须非空，否则 `ValidationError('review_note_required')` 400（退回意见必填）。
    - 更新 review：`approved` → `status='approved', decision='approved'`；退回 → `status='changes_requested', decision='changes_requested'`；写 `decided_by=actorId`、`decided_at`、`review_note`（保留/记录意见）、`version+1`。
    - **任务状态联动（同一事务内）**：
      - `approved`：在任务 scheme 中找 `category === 'done'` 的 enabled 目标状态（优先指定 `statusId` 参数若提供且合法，否则第一个 enabled done 状态），用 BFS `findStatusPath` 找当前 `status_id` 到目标 done 状态的最短合法迁移路径；**若无合法路径抛 `GuardRejectedError('no_transition_to_done')` 422 并整事务回滚**（审核通过与任务完成必须一致，状态不允许不能假通过）。找到路径则逐步调 `transitionTaskInTransaction`（传 `skipReviewGuard: true`）推进到 `done`（完成时间/里程碑/通知钩子由 `transitionTaskInTransaction` 自然触发）。若任务已经是 `done` 类别状态则无需迁移（幂等状态）。
      - `changes_requested`：优先找目标 `category === 'active'` 状态的最短 BFS 路径，若无路径再找 `category === 'todo'` 的路径；找到则逐步迁移退回（带 `skipReviewGuard: true`），找不到保持当前业务状态（审核结果仍为退回，状态可人工再调）。
    - 写 activity（kind `review.decided`，payload `{ reviewId, decision, artifactVersion, reviewNote }`）与 audit/outbox；给交付提交人 `artifact.submitted_by`（非审核人本人）发 `kind: 'feedback'` 通知（通过标题 `交付审核已通过：...` 或退回标题 `交付被退回修改：...`，body 带 `reviewNote`，`dedupeKey: 'review-result:' + reviewId`）。
- **待审守卫接入 `transitionTaskInTransaction`**（`src/modules/store/sqlite-store.ts`）：
  - `TransitionTxInput` 新增**内部可选参数** `skipReviewGuard?: boolean`。
  - 在 `canTransition` 通过后：若 `targetCategory === 'done' && !input.skipReviewGuard`，查询 `SELECT id FROM review WHERE task_id = ? AND status = 'pending' LIMIT 1`——存在则抛 `GuardRejectedError('artifact_review_pending')`（422 `guard_rejected`）。
  - **绝不从客户端命令/REST body 读取或透传 `skipReviewGuard`**（`task-handlers` 只透传固定字段，路由测试验证客户端传 `skipReviewGuard: true` 也照样 422）。
  - 无 pending 审核单的任务 `task.move` 到 `done` 行为与现状完全一致（全部旧测试不受影响）。
- 导出纯函数 `findStatusPath(scheme, fromStatusId, targetStatusId): string[] | null`（BFS 最短路径，返回不含起点、含终点的 statusId 数组；起点=终点返回 `[]`；无路径返回 `null`）供单测直接验证。

## 3. REST 接口（根与 web-shell 双挂载）

- `GET / POST /api/v1/tasks/[id]/artifacts`
  - GET → `{ artifacts: [...] }`（按版本号 DESC；每项含 `id, artifactVersion, title, summary, links, runId, submittedBy, createdAt`）。
  - POST body `{ title?, summary?, links?, runId?, submitForReview?, reviewerId?, criteria? }`：
    - 仅创建交付版本：201 `{ artifact }`。
    - `submitForReview: true`：同一事务内创建交付版本 + 提交审核（返回 201 `{ artifact, review, task }`——`task` 返回最新任务状态/版本 JSON 便于前端同步）。
- `GET / POST /api/v1/tasks/[id]/reviews`
  - GET → `{ reviews: [...] }`（按创建时间 DESC；每项内嵌锁定版本的 `artifact: { id, artifactVersion, title, summary, links }` 摘要对象及 `reviewerName`/`decidedByName` 名称方便显示）。
  - POST body `{ artifactId?, reviewerId?, criteria? }` → 201 `{ review, task }`。
- `PATCH /api/v1/tasks/[id]/reviews/[reviewId]` body `{ decision: 'approved'|'changes_requested'|'withdrawn', reviewNote?, expectedVersion }` → 200 `{ review, task }`（`task` 为最新任务 JSON，便于详情看板同步状态与版本）。

新增 `ReviewNotFoundError` 映射 404。

## 4. UI（Pactor 组件）接入详情面板

- 新组件 `packages/task-app/src/frontend/components/TaskReviewPanel.tsx`，props `{ taskId: string; taskTitle?: string; fetcher?: FieldsFetcher; onTaskChanged?: () => void }`，挂在 `TaskBoardView` 详情区（自定义属性区之后、`TaskCollaborationPanel` 之前），`key={selected.id}` 随任务切换重置。
- 所有功能控件用 Pactor `Card/Button/Input/Textarea/Checkbox/Segmented/Badge/Tag/Markdown/Empty`：
  - 加载并展示交付版本列表（`v{n}` `Badge`、标题、`Markdown` 渲染 `summary`、可点击链接 `<a>`、提交者与时间；最新一个显示 `Tag`「最新」）。
  - 提交交付表单：标题 `Input ariaLabel="交付标题"`、说明 `<label htmlFor>` 关联 `Textarea`（文本「交付说明」）、链接输入 `Input ariaLabel="交付链接"`（支持逗号或换行分隔多链接）、`Checkbox label="同时提交审核"`、指定审核人 `Segmented`（「自动指定」`''` + 成员名 value=id，成员从 `/api/v1/members` 加载）、验收标准 `Input ariaLabel="验收标准"`，按钮 `Button`「提交交付版本」。成功后清空表单、刷新列表并调 `onTaskChanged`，提示「交付版本已提交」或「已提交交付并发起审核」。
  - 已有交付物但无 pending 审核单且未勾选同时提审时，也可单独「发起审核」按钮（`data-testid` wrapper 或 Pactor Button 文本「对最新交付发起审核」）：取 `selectedArtifactId`（默认最新）调 `POST .../reviews`。
  - 审核历史列表：每项 `Badge` 显示状态中文（待审核/已通过/退回修改/已撤回），显示「锁定交付 v{artifactVersion}」、审核人、审核意见、验收标准。对 `status === 'pending'` 的审核单在 `<div data-review-pending={id}>` 内展示：审核意见 `Textarea`（关联 label「审核意见」）、`Button`「通过审核」（variant primary）、`Button`「退回修改」（danger）、`Button`「撤回送审」→ `PATCH` decision 接口；成功后调 `onTaskChanged` 刷新看板任务（同步状态与版本）并刷新面板、显示对应提示；失败原因显示在面板唯一 `role="alert"` 中。
- `TaskBoardView` 挂载处传 `onTaskChanged={() => void reload()}`；同时在 `TaskCollaborationPanel` 的 `ACTIVITY_LABELS` 补 `'artifact.submitted'`、`'review.submitted'`、`'review.decided'` 中文标签（活动流已有显示变更记录的能力）。

## 5. 测试策略
- 迁移 v9 测试（版本 `[1..9]`、count 9；部分唯一索引同任务只能一个 pending review 但可有多条历史 approved/changes_requested 记录）。
- `review-store` 测试（权限：viewer 非执行者不可提交成果、被分配执行者 viewer 可提交成果；URL 校验；pending 唯一与重复提审 422；无交付提审 400；自审指定拦截与未指定自审拦截；Bot 审核拦截；非指定审核人 403；退回意见必填 400；撤回权限；approve 通过合法迁移到 done 且锁版本；直接 `transitionTaskInTransaction` 到 done 被 `artifact_review_pending` 拦截而内部 `skipReviewGuard` 不暴露给客户端；reject 退回到 active 类别状态；重交新版本使旧 pending 变 withdrawn 且产生 version+1 新交付；审核决定通知收件人）。
- 路由测试（完整 HTTP handler 闭环 + 客户端在 body 伪造 `skipReviewGuard: true` 依然 422 + web-shell 401/200 + 跨项目不可见 404）。
- UI jsdom 测试（提交成果勾选同时提审、历史列表状态、通过/退回/撤回按钮调用参数、退回未填意见错误展示与填意见后成功回调 `onTaskChanged`）。
- 全量测试、类型检查、两端生产构建、真实库备份迁移 v9、Chrome E2E（UI 提交交付并提审 → 尝试 API 直接 task.move 到 done 被 422 → 指定审核人或管理员 UI 点通过 → 任务进 done 列；再建任务提审 → 不填意见点退回提示错误 → 填意见退回 active → 重交新版本使旧 pending 自动撤回 → 新审核通过后看板完成列出现任务 → 消息中心出现审核通知）。截图目检并清理。
