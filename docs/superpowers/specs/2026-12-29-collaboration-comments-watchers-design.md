# 评论、关注与任务活动流设计

**Goal:** 按文档 4.2（Comment/Activity、TaskParticipant）与 5.2 落地任务评论（Markdown 文本、一层线程回复、@人/@Bot、编辑历史保留、软删除）、关注/订阅（关注不扩权、按事件种类订阅）以及含字段修改前后值脱敏的统一活动流，并接入任务详情页。

## 1. 数据模型（Migration v5）

- `comment`：`id` PK（`cm_<16hex>`）、`workspace_id`、`task_id`、`parent_comment_id`（仅一层回复，顶级为 NULL）、`body`（Markdown 文本）、`kind`（服务端固定写 `'user'`，避免客户端伪造 system/ai 来源）、`created_by`、`created_at`、`updated_at`、`edited_at`（首次编辑后置时间）、`deleted_at`（软删除可空）、`version`（默认 1）。
- `comment_revision`：`id` PK、`comment_id`、`body`（被替换掉的旧正文）、`edited_by`、`edited_at`、`revision_no`（从 1 递增，按编辑顺序追加历史快照）。
- `comment_mention`：`comment_id`、`principal_id`、`created_at`，PK `(comment_id, principal_id)`；评论编辑时同事务同步更新提及集合（软删除后提及记录保留在库中但不再触发新事件）。
- `task_participant`：`task_id`、`principal_id`、`role`（本期实现 `'watcher'`）、`events_json`（订阅事件种类数组，默认 `['comment','mention','status','update']`）、`created_at`，PK `(task_id, principal_id, role)`。
- 复用既有 `activity` 表记录评论生命周期事件（`comment.created`、`comment.edited`、`comment.deleted`），活动流接口统一从 `activity` 按 `created_at ASC, rowid ASC` 读取；`task-store.ts` 的 `task.updated` 活动 payload 补充 `description` 与自定义 `data` 前后值，使自定义字段修改也进入活动流。

## 2. 权限与规则

- 任务可见性：复用 `getVisibleTaskContext(db, taskId, actorId)`；不可见或已归档任务一律 404（不泄露任务存在性）。
- **发表评论/回复**：需 `canEditProjectTasks`（项目 owner/admin/editor；项目 viewer 只读不可评论，返回 403）。正文去空白后非空、长度 ≤ 10000。
  - 回复时 `parentCommentId` 必须指向同任务下**未删除的顶级评论**（不允许回复子回复或跨任务评论），否则 400 `invalid_parent_comment`。
  - 评论创建者自动加入任务关注列表（`INSERT OR IGNORE` role `'watcher'`，不覆盖其已有订阅配置）。
- **编辑评论**：仅评论作者本人（项目管理员也不可改写他人正文）且评论未删除；需 `expectedVersion` 匹配（冲突 409，非作者 403）。同事务把旧正文写入 `comment_revision`（`revision_no = 旧 version`）、更新 `body`/`edited_at`/`updated_at`/`version+1`、重算提及，并写 `activity`（`comment.edited`）。
- **删除评论**：软删除（`deleted_at` 置时间、`version+1`），仅**作者本人或项目管理员/负责人（`canManageProject`）**可操作；API 返回列表中已删除评论 `deleted: true` 且 `body` 置空（保留线程占位），原始正文在数据库行与历史表中保留；写 `activity`（`comment.deleted`）。已删除评论不能再编辑、回复或重复删除（重复删除幂等返回或拒绝？选拒绝 `GuardRejectedError('comment_already_deleted')` 422 保持显式，或幂等返回——选**幂等返回当前已删除状态 200** 方便客户端重试）。
- **@ 提及校验**：
  - 提及集合 = 显式 `mentions` 数组 ∪ 正文正则 `@([A-Za-z0-9_-]+)` 解析出的 ID（去重）。
  - 每个被提及 principal 必须是当前工作空间的 active 成员，**且能读取该任务所属项目**（`canReadProject`），否则 400 `mention_principal_not_authorized:<id>`（避免通过提及把私有任务泄露给无权限者或外部人）。
  - 编辑评论时同样校验新提及集合（被移除的旧提及删除）。
- **关注/订阅（TaskParticipant watcher）**：
  - 读任务可见即可关注/取消关注自己；`POST /watch` body `{ events?: string[] }` 幂等设置订阅（重复关注更新 `events_json` 返回 200），`DELETE /watch` 取消关注幂等。支持事件键白名单 `['comment','mention','status','update']`，非法事件键 400 `invalid_subscription_events`。
  - **关注不自动获得任何额外读写权限**（不修改 `canReadProject`/`canEditProjectTasks`）；非项目可读成员不能通过关注接口访问或订阅该任务（404）。项目 viewer 可关注/读取评论但不能发评论/改任务。
  - `GET /watchers` 返回 `{ watchers: [{ principalId, name, events }], isWatching }`（不泄露不可读任务）。

## 3. 活动流与脱敏（`GET .../activity`）

- 从 `activity` 表按任务读取（含既有 `task.created`、`task.status_changed`、`task.updated` 与新增 `comment.*`），返回 `{ activities: [{ id, taskId, kind, actorId, createdAt, payload }], rowCount }`，稳定排序 `created_at ASC, rowid ASC`。
- 脱敏规则：字段值 key 命中敏感正则 `/password|secret|token|credential|privatekey/i` 或字典字段 `field_def.settings.sensitive === true`（fieldId 对应 key）时，`payload.before` / `payload.after` 对应字段值替换为 `'***'`。仅输出 API 层脱敏，数据库审计保留原始记录。
- 评论 `body` 全文不重复塞入 `activity`（`comment.created` 的 activity payload 含 `{ commentId, parentCommentId, authorId, mentionPrincipalIds }`），避免评论正文在日志里重复扩散；列表页活动流可由 UI 结合评论列表展示。

## 4. REST 路由（根与 web-shell 双挂载）

- `GET / POST /api/v1/tasks/[id]/comments`
  - GET 返回 `{ comments: [...] }`：顶级评论按 `created_at ASC, rowid ASC`，每项含 `id, taskId, parentCommentId, body, kind, createdBy, authorName, mentionPrincipalIds, createdAt, updatedAt, editedAt, deleted, version, replies: [...]`（`replies` 同结构不含嵌套 replies 或空数组）。已删除项 `body: ''`、`deleted: true`。
  - POST body `{ body, parentCommentId?, mentions? }` → 201 `{ comment }`。
- `PATCH / DELETE /api/v1/tasks/[id]/comments/[commentId]`：编辑 / 软删除，返回 `{ comment }` 或 `{ ok: true, comment }`。
- `GET /api/v1/tasks/[id]/comments/[commentId]/history` → `{ revisions: [{ body, editedBy, editedAt, revisionNo }], current: { body, version, editedAt, updatedAt } }`（任意可读成员可看历史）。
- `GET /api/v1/tasks/[id]/watchers`、`POST / DELETE /api/v1/tasks/[id]/watch`。
- `GET /api/v1/tasks/[id]/activity`。

## 5. 详情页协作面板 `TaskCollaborationPanel`

- 组件位于 `packages/task-app/src/frontend/components/TaskCollaborationPanel.tsx`，props `{ taskId: string; fetcher?: FieldsFetcher }`，在 `TaskBoardView` 详情区自定义属性块下方挂载（`selected` 切换时随 `taskId` 重载）。
- 顶部关注条：`关注` / `已关注` 切换按钮（`data-testid="watch-toggle"`）与关注人数/关注人名单展示。
- 两个 Tab：`评论`、`活动记录`（`data-testid="collab-tab-comments"` / `collab-tab-activity`）。
  - 评论区：正文 textarea `aria-label="发表评论"`、成员提及选择（原生 `<select aria-label="选择提及成员">` 选中后加入提及 chips，可移除）+ `发表评论` 按钮。顶级评论渲染作者名、时间、已编辑标记、`@提及` chips、正文（`whiteSpace: pre-wrap` 展示 Markdown 源文本）及回复缩进区。
  - 每条未删除评论操作：`回复`（内联回复输入框 `aria-label="回复内容"` + `发表回复` 按钮）、`编辑`（仅对当前身份本人评论展示或全部展示由后端兜底——前端无当前用户接口时全部展示编辑/删除，后端 403 时展示错误提示；当前 session 身份前端可简单对所有评论显示操作按钮，由后端裁决权限并把 403 原因显示在面板错误框中，简单一致）、`历史`（展开历史版本列表）。
  - 已删除评论显示 `该评论已删除` 占位，隐藏编辑/删除/回复入口，保留其回复内容。
  - 活动 tab：按时间升序展示活动类型中文标签、操作者、时间与字段前后值变更摘要（已脱敏值显示 `***`）。
