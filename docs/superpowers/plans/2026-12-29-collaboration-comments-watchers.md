# Collaboration (Comments / Watchers / Activity) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SQLite v5 评论/修订历史/提及/关注表与 store 规则、活动流脱敏、REST 双端接口与任务详情协作面板。

**Architecture:** `collaboration-store.ts`（纯 store + 事务）→ `collaboration-handlers.ts`（权限/参数/错误映射）→ 根与 web-shell 路由。UI 组件 `TaskCollaborationPanel` 挂载到 `TaskBoardView` 详情区并随模块构建装配。

**Tech Stack:** better-sqlite3、Next.js 16 Route Handlers、React 19、Vitest（node/jsdom）、Playwright（真实浏览器验证）。

## Global Constraints

- 严禁 git 写操作；保留既有未提交改动；根新路由不导出 `runtime`/`revalidate`；`context.params` 为 Promise。
- web-shell 路由使用 `getShellHandlersForRequest` 返回对象上的 `collaboration` handler 包（先给 `getShellHandlersForRequest` 加 `collaboration`），并用相对路径 import（层数用 `path.relative` 算准）。
- `CommentNotFoundError` 加到 `errors.ts` 并在 `toErrorResult` 映射 404。
- TDD 先 RED 后 GREEN；最后跑全量测试、类型、构建、真实库备份迁移与 Chrome E2E。

### Task 1: Migration v5 与错误类型

**Files:** `src/modules/store/migrations.ts`、`src/modules/store/errors.ts`、`src/modules/server/task-handlers.ts`（`toErrorResult` 增加 `CommentNotFoundError` 404）、`src/modules/store/task-store.ts`（`updateTaskInTransaction` 活动 payload 补 `description` 与 `data` 前后值）
**Test:** `tests/migrations-and-organization.test.ts`（版本 `[1,2,3,4,5]`、count 5）+ 新 `tests/collaboration-migration.test.ts`（4 张表存在、`comment_mention` 联合主键去重）。

- [x] 写测试 → RED → 实现 v5（`comment`、`comment_revision`、`comment_mention`、`task_participant`，索引 `idx_comment_task (task_id, parent_comment_id, created_at)`、`idx_comment_revision (comment_id, revision_no)`）→ GREEN。

### Task 2: `collaboration-store.ts` 核心逻辑与活动脱敏

**Files:** Create `src/modules/store/collaboration-store.ts`、Modify `src/modules/store/task-store.ts`（若 Task 1 已改 activity payload 此处验证脱敏测试）、Test `tests/collaboration-store.test.ts`

**Interfaces (Produces):**
- `SUBSCRIPTION_EVENTS = ['comment', 'mention', 'status', 'update'] as const`
- `createComment(db, { workspaceId, taskId, actorId, body, parentCommentId?, mentions? }): CommentRecord`（内部用 `getVisibleTaskContext` 校验可读与项目，未读/归档抛 `TaskNotFoundError`；非 `canEditProjectTasks` 抛 `PermissionDeniedError`）
- `editComment(db, { commentId, taskId, actorId, body, expectedVersion, mentions? }): CommentRecord`
- `deleteComment(db, { commentId, taskId, actorId, expectedVersion }): CommentRecord`（重复删除幂等返回已删除记录）
- `listCommentsTree(db, { taskId, actorId }): Array<CommentApi>`（在 handler 组装或 store 直接返回带 `authorName`/`mentionPrincipalIds`/`replies` 的 API 对象——直接在 store 组装 API 形状减少重复：`CommentApiItem` 含 `id, taskId, parentCommentId, body, kind, createdBy, authorName, mentionPrincipalIds, createdAt, updatedAt, editedAt, deleted, version, replies`）
- `getCommentHistory(db, { commentId, taskId, actorId }): { revisions, current }`
- `setWatcher(db, { taskId, actorId, principalId?: string, events?: string[], watching: boolean }): { watching, events }`（仅允许本人操作：`principalId` 省略即本人）
- `listWatchers(db, { taskId, actorId }): { watchers: Array<{ principalId, name, events }>, isWatching }`
- `listTaskActivity(db, { taskId, actorId }): Array<{ id, taskId, kind, actorId, createdAt, payload }>`（读取 `activity` 并脱敏敏感 key）
- 导出 `parseMentionIds(body: string, explicit?: string[]): string[]` 供单测。

- [x] 写失败测试覆盖 spec 全部规则（线程限制、提及权限校验（不可读项目的成员不能被提及、非 workspace 成员拒绝）、viewer 可读评论与关注但不能评论、编辑留历史与版本冲突、仅作者可编辑而管理员可删他人评论、删除后 body 置空且原正文在库、自动关注作者、关注不扩权、活动脱敏自定义 `sensitive` 字段与 `token` 键名）。
- [x] RED → 实现 store → GREEN。

### Task 3: Handlers、工厂、双端路由与路由测试

**Files:**
- Create: `src/modules/server/collaboration-handlers.ts`（`createCollaborationHandlers({ db, actor })` 薄封装 store + `toErrorResult` + `authError`（principal active + workspace membership 先校验 401/403，再调用 store 的 404 任务可见性））
- Modify: `src/modules/server/default-handlers.ts`（`getCollaborationHandlersForActor`）、`apps/web-shell/src/backend/task-handlers.ts`（返回 `collaboration`）
- Create 路由（各 ×2 根与 web-shell，注意 `expectedVersion` 在 DELETE body 或 query 均可）：
  - `api/v1/tasks/[id]/comments/route.ts`（GET/POST）
  - `api/v1/tasks/[id]/comments/[commentId]/route.ts`（PATCH/DELETE）
  - `api/v1/tasks/[id]/comments/[commentId]/history/route.ts`（GET）
  - `api/v1/tasks/[id]/watchers/route.ts`（GET）
  - `api/v1/tasks/[id]/watch/route.ts`（POST/DELETE）
  - `api/v1/tasks/[id]/activity/route.ts`（GET）
- Test: `tests/collaboration-routes.test.ts`

- [x] 写路由测试（根 admin cookie `u-1` 发评论带提及 → 另一默认用户无 cookie 身份读/编辑被拒 403（因默认 u-demo-1 非作者）→ 项目管理员删除 → 历史接口保留原正文 → watch/unwatch → activity 流含 `comment.created` 且敏感值脱敏；web-shell 无 cookie 401、带 cookie 200）。
- [x] RED → 实现 handler/工厂/12 个路由文件 → GREEN（跑全量 `pnpm test`）。

### Task 4: `TaskCollaborationPanel` 组件与详情挂载

**Files:**
- Create: `packages/task-app/src/frontend/components/TaskCollaborationPanel.tsx`
- Modify: `packages/task-app/src/frontend/components/TaskBoardView.tsx`（在详情 `detail-custom-fields` 区块之后渲染 `<TaskCollaborationPanel key={selected.id} taskId={selected.id} fetcher={fetcher} />`）
- Test: `packages/task-app/tests/task-collaboration-panel.test.tsx`（jsdom）

**Interfaces & 选择器:**
- `TaskCollaborationPanel({ taskId, fetcher })`
- 容器 `data-testid="task-collaboration-panel"`；`data-testid="watch-toggle"` 按钮；Tab `collab-tab-comments` / `collab-tab-activity`。
- 评论输入 `aria-label="发表评论"`、提及下拉 `aria-label="选择提及成员"`、发布按钮 `发表评论`；评论项 `data-comment-id={id}`；每项按钮 `回复` / `编辑` / `删除` / `历史`（用 `within(commentRow)` 定位，避免多条评论时重名）。
- 内联回复输入 `aria-label="回复内容"` + 按钮 `发表回复`；内联编辑输入 `aria-label="编辑评论内容"` + 按钮 `保存评论修改`；历史区域 `data-testid={`comment-history-${id}`}`。
- 面板错误统一一个 `<div role="alert">` 展示服务端 `reason`（成功操作清空 error）。

- [x] 写失败测试：发评论（带提及 chip）POST 并出现在列表 → 回复出现在 `replies` → 编辑调 PATCH 带 `expectedVersion` → 历史展开显示旧正文 → 删除后显示 `该评论已删除` → watch 按钮切换 POST/DELETE → 切活动 tab 渲染活动项与脱敏 `***`。
- [x] RED → 实现组件与 `TaskBoardView` 挂载 → GREEN。

### Task 5: 全量构建、备份迁移 v5 与真实浏览器 E2E

- [x] 根 `pnpm test`、`pnpm typecheck`、`pnpm build`；`packages/task-app` `tsc` + `build:module`；`apps/web-shell` `tsc` + `pnpm build`。
- [x] 真实 `.data` 备份到临时文件验证迁移 `[1..5]`、7 条种子保留、原库哈希不变。
- [x] 隔离临时库起 `web-shell` 生产服务，用 `playwright-cli` Chrome 验证：登录 → `/tasks/board` 选种子卡片 → 评论区发带提及评论、回复、编辑并查历史、关注切换、活动 tab 显示记录，截图目检；完成后关闭浏览器、停服务、清理临时文件与 `.playwright-cli`。
