# Bot 等待输入/等待审批与消息中心、评论联动设计

**Goal:** 落实设计文档 [489]/[490]（运行日志不刷评论流、默认展示摘要、重复事件聚合防刷屏）与 `waiting_input` / `waiting_approval` 九态闭环：Bot 等待时自动生成摘要评论与对应分类的通知，人类回复评论或在 Run 面板点恢复后唤醒 Bot 继续执行。

## 1. 数据模型
无需新 Migration，复用 `comment.kind`（Bot 摘要写 `'bot'`，普通用户评论 `'user'`）、`notification.kind`（`feedback` / `review`）与 `run_event`。

## 2. 摘要评论（`reportRunStatus` 内）
- 仅当有效租约、状态转换成功且 `fromStatus !== input.status`（状态真实变化）时写一条顶层摘要评论，避免重复汇报刷屏：
  - `running`：`[Bot 正在执行] <botName>：{message || '开始执行'}`
  - `waiting_input`：`[Bot 等待反馈] <botName>：{message || '需要补充信息后继续'}（在评论区回复即可唤醒继续执行）`
  - `waiting_approval`：`[Bot 等待审批] <botName>：{message || '需要审批后继续'}`
  - `succeeded`：`[Bot 结果已提交] <botName>：{message || '执行完成'}（待审核验收，任务业务状态以审核结果为准）`
  - `failed`：`[Bot 执行失败] <botName>：{message || '执行异常'}（可查看运行详情或重试）`
  - `paused` 不写摘要评论；心跳与 `events` 接口永不写评论。
- 直接插入 `comment`（`kind='bot'`, `created_by=run.bot_principal_id`, `parent_comment_id=NULL`），不走用户评论的 `createComment`（避免给 Bot 加 watcher、解析 `@mention` 或触发新的评论通知刷屏）。RunEvent 照常记录详细状态。
- 公开 `listCommentsTree` 已输出 `kind` 与 `authorName`（取 principal 名），前端无需改接口。

## 3. 消息中心分类通知（同 attempt 聚合）
在 `reportRunStatus` 有效租约更新后（不论 `from` 是否相同，靠 dedupeKey 聚合）：
- `waiting_input`：发 `kind: 'feedback'`（消息中心「待反馈」），标题 `Bot 等待反馈：<task.title>`，body 为 Bot 的 message，收件人为人类触发者（`triggered_by` 为 user 且 active）否则任务 human `owner_id`；`dedupeKey = 'run-waiting-input:' + run.id + ':attempt-' + run.attempt`，`skipSelf: false`。同一 Run 同一 attempt 重复汇报触发 `aggregate_count` 聚合而非多条刷屏。
- `waiting_approval`：同上，发 `kind: 'review'`（「待审核」），标题 `Bot 执行等待审批：<task.title>`，`dedupeKey = 'run-waiting-approval:' + ...`。

## 4. 唤醒继续执行
- `controlRun` `resume` 允许源状态从 `paused` 扩展为 `paused | waiting_input | waiting_approval` → `running`：保留原 `lease_token` 并续期 `lease_expires_at = now + 60s`、更新 `last_heartbeat_at`、version+1，写 `control` RunEvent。其他源状态仍 422 `invalid_control_state`。
- 人类评论自动唤醒 `waiting_input`：新增 `resumeWaitingInputRunForFeedback(db, { taskId, actorId, commentId, nowIso? }): { woken: boolean; runId?: string }`：
  - 调用者 principal 必须为 `kind='user'` 且 `status='active'`（Bot 评论不触发，防自唤醒死循环）；
  - 任务对调用者可见（`getVisibleTaskContext`）；
  - 查该任务 `status='waiting_input'` 最新一条 Run：将其改为 `running`、续租 60 秒、保留 `lease_token`、bump version、写 `status` RunEvent（payload `{ from, to, commentId }`）返回 `{ woken: true, runId }`；无等待输入 Run 返回 `{ woken: false }`。
- 在 `collaboration-handlers.ts` `handleCreateComment` 创建评论成功后调用（外层 try/catch 保护，异常不影响评论返回），响应 body 增加 `wokenRunId: string | null`（原 `comment` 字段不变）。

## 5. UI（Pactor 组件）
- `TaskRunsPanel`：当 `r.status` 为 `'waiting_input'` 或 `'waiting_approval'` 时显示「恢复执行」按钮（调 `control` `action: 'resume'`，传 `expectedVersion`），旁边保留「取消」按钮；原有其他 active 状态「取消」逻辑不变。
- `TaskCollaborationPanel`：
  - 新增可选 `onTaskChanged?: () => void` prop；`submitNewComment` / `submitReply` 响应 `wokenRunId` 非空时调用 `props.onTaskChanged?.()`。
  - 评论 `c.kind === 'bot'` 时作者名旁显示 `<Badge text="Bot 摘要" variant="secondary" />`，并隐藏该条的「编辑 / 删除 / 历史」按钮（保留「回复」方便人类直接回复唤醒）。
- `TaskBoardView`：给 `TaskCollaborationPanel` 传 `onTaskChanged={() => setRunsRefresh((n) => n + 1)}`，评论唤醒后上方 Run 卡片立即刷新为「运行中」。

## 6. 测试与验证
- store 测试：摘要评论内容/条数（状态不变重复汇报不新增评论、日志事件不写评论）、通知 kind 分类与 `aggregate_count` 聚合、`resume` 放开两态且保留租约续期、人类评论唤醒 Bot 保留 lease 而 Bot principal 评论不唤醒。
- handler 路由测试：POST 评论返回 `wokenRunId` 且 Run 变 running。
- jsdom 测试：Run 面板 waiting 状态显示恢复按钮；协作面板 Bot 摘要 Badge、隐藏编辑删除、回复后回调触发。
- 全量测试/构建/哈希校验 + Chrome E2E（waiting_input → 消息中心待反馈通知与摘要评论 → UI 评论回复自动唤醒 → waiting_approval → 恢复按钮恢复 → 截图目检 → 清理）。
