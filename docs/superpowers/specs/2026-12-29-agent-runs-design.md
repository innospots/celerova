# Agent/Bot Profile 与执行 Run 基础模型设计

**Goal:** 按文档 4.2（`AgentProfile/Run`）、6.1–6.3 与 12.4 落地 Bot 执行档案（AgentProfile）、执行 Run（九态状态机、原子 claim、租约 lease/续期/过期 lost、attempt 与有界重试）、RunEvent 运行事件（eventId 去重、晚到结果存历史不生效）和用户控制命令（pause 按 adapter capability 诚实处理/resume/cancel/retry/takeover），严格与任务业务状态分离，并提供详情页 Run 监控与控制面板（Pactor 组件）。

## 1. 数据模型（Migration v11）

### `agent_profile` 表
- `id TEXT PRIMARY KEY`（`agp_<16hex>`）、`workspace_id TEXT NOT NULL`、`principal_id TEXT NOT NULL UNIQUE`（关联 `principal.id`，必须是该空间 active 的 `kind='bot'` principal）、`display_name TEXT NOT NULL`、`adapter TEXT NOT NULL DEFAULT 'external-pull'`（适配器标识）、`skills_json TEXT NOT NULL DEFAULT '[]'`（业务技能标签字符串数组）、`control_caps_json TEXT NOT NULL DEFAULT '{"pause":true,"resume":true,"cancel":true}'`（adapter 支持的控制能力 flags）、`claim_mode TEXT NOT NULL DEFAULT 'manual'`（`'manual'` 手动领用 / `'auto_assign'` 自动响应分配）、`max_attempts INTEGER NOT NULL DEFAULT 3`（有界重试上限，1–10）、`enabled INTEGER NOT NULL DEFAULT 1`（启停：停用禁止新 Run 但允许已有 Run drain）、`config_ref TEXT`（`configRef` 配置引用可空）、`last_heartbeat_at TEXT`（最近心跳投影）、`version INTEGER NOT NULL DEFAULT 1`、`created_at TEXT NOT NULL`、`updated_at TEXT NOT NULL`。
- 索引 `(workspace_id, enabled)`。

### `run` 表
- `id TEXT PRIMARY KEY`（`run_<16hex>`）、`workspace_id`、`task_id`、`agent_profile_id`、`bot_principal_id`（执行 Bot principalId 快照）、`status TEXT NOT NULL DEFAULT 'queued'`（九态：`queued/running/waiting_input/waiting_approval/paused/succeeded/failed/canceled/lost`）、`attempt INTEGER NOT NULL DEFAULT 1`、`max_attempts INTEGER NOT NULL DEFAULT 3`、`lease_token TEXT`（租约凭据，仅内部及 claim 响应返回，列表/详情 API 不泄露原文）、`lease_expires_at TEXT`、`progress REAL`（0–100 可空）、`step TEXT`（当前步骤可空）、`last_heartbeat_at TEXT`、`started_at TEXT`、`ended_at TEXT`、`last_message TEXT NOT NULL DEFAULT ''`、`triggered_by TEXT`、`version INTEGER NOT NULL DEFAULT 1`、`created_at`、`updated_at`。
- 部分唯一索引 `idx_run_active_unique ON run(task_id) WHERE status IN ('queued','running','waiting_input','waiting_approval','paused')`：数据库层保证**同一任务最多一个活跃执行 Run/租约**（paused 仍属未终结活跃执行）。
- 索引 `(workspace_id, status)`、`(bot_principal_id, status)`、`(task_id, created_at)`。

### `run_event` 表
- `id TEXT PRIMARY KEY`、`run_id TEXT NOT NULL`、`attempt INTEGER NOT NULL`、`event_id TEXT NOT NULL`（客户端幂等事件 ID；未传时服务端生成 UUID）、`type TEXT NOT NULL`（如 `log/step/progress/status/error/control/heartbeat/output/late_result`）、`level TEXT NOT NULL DEFAULT 'info'`、`message TEXT NOT NULL DEFAULT ''`、`payload_json TEXT NOT NULL DEFAULT '{}'`、`is_stale INTEGER NOT NULL DEFAULT 0`（1 表示晚到或失效租约产生、仅存档不生效的事件）、`created_at TEXT NOT NULL`，**`UNIQUE(run_id, event_id)`**（事件去重，重发同 eventId 忽略不重复入库），索引 `(run_id, attempt, created_at)`。

## 2. AgentProfile 规则（`agent-profile-store.ts`）

- 读取：workspace active 成员可读（handler `authError` 校验）。列表每项附 `skills`（数组）、`controlCaps`（对象）、`online`（`last_heartbeat_at` 距 `now` < 90 秒为 true，可注入 `nowIso` 计算）和 `activeRunCount`（该 profile 非终态 Run 数）。API 输出包含 `principalId, displayName, adapter, claimMode, maxAttempts, enabled (boolean), configRef, lastHeartbeatAt, version, ...`。
- 创建 `POST /api/v1/agent-profiles`（需 workspace `owner`/`admin`）：
  - body 传 `principalId` 时必须已存在且为该 workspace 的 `kind='bot'` principal 且 active（否则 `ValidationError('invalid_bot_principal')` 400）；若未传 `principalId` 则创建新 Bot `principal`（id `bot_<16hex>`、`kind='bot'`、`name` 取 `name || displayName || 'Agent Bot'`、status `'active'`）并加入当前 workspace `membership`（role `'member'`）。创建新 principal 场景 `name` 必填非空（传 `principalId` 时 `name` 可省略默认取 principal 名）。
  - 校验 `maxAttempts` 若传为 1–10 整数；`claimMode` ∈ `manual|auto_assign`；`adapter` 默认 `'external-pull'`；`skills` 为字符串数组（可选默认 `[]`）；`controlCaps` 为对象（布尔键 `pause/resume/cancel`，缺省 `pause:true, resume:true, cancel:true`）。
  - 可选 `projectIds?: string[]`：若提供，要求当前操作者对每个 project 有 `canManageProject`（否则 403 `PermissionDeniedError`），并将 Bot principal 以 `'editor'` 角色加入这些项目成员（`setProjectMember`）——让新注册的 Bot 立即具备指定项目的执行与读取权限。Bot 后续能否对某任务建 Run 仍由 Bot 自身 `canReadProject` 校验（无权限私有项目直接建 Run 拒绝 400/403，不允许 Bot 借用管理员身份越权）。
  - `principal_id` 已有 profile 时返回 400 `agent_profile_already_exists`。写 audit/outbox `agent_profile.created`。返回 201。
- 更新 `PATCH /api/v1/agent-profiles/[id]`（需 workspace `owner`/`admin` + `expectedVersion` 匹配 409）：支持 `name`/`displayName`、`adapter`、`skills`、`controlCaps`（合并 flags 布尔）、`claimMode`、`maxAttempts`、`enabled`（boolean）、`configRef`；字段校验与创建一致。`enabled: false` 后**禁止新 Run**，既有活跃 Run 可继续心跳与上报完成（drain）。写 audit/outbox `agent_profile.updated`。`GET` 详情单条可选（`GET /api/v1/agent-profiles/[id]` 加上方便前端刷新，支持）。

## 3. Run 规则（`run-store.ts`）

常量与类型：
- `RUN_STATUSES = ['queued','running','waiting_input','waiting_approval','paused','succeeded','failed','canceled','lost'] as const`；`ACTIVE_RUN_STATUSES = ['queued','running','waiting_input','waiting_approval','paused']`；终态 `succeeded/failed/canceled/lost`。
- `runToApi(row)`：camelCase 输出（`id, taskId, agentProfileId, botPrincipalId, botName?, status, attempt, maxAttempts, leaseExpiresAt, hasLease: Boolean(leaseToken), leaseValid: Boolean(leaseToken && leaseExpiresAt > now), progress, step, lastHeartbeatAt, startedAt, endedAt, lastMessage, triggeredBy, version, createdAt, updatedAt`）——**绝不输出 `lease_token` 字段**（只 `hasLease`/`leaseValid`）。`run_event` 输出 camelCase（`id, runId, attempt, eventId, type, level, message, payload, isStale: Boolean, createdAt`）。
- 权限基线：查看任务的 Run/事件需任务对当前用户可读（`loadVisibleTask` 内部实现同 relation-store 不 import task-store，或 import `getVisibleTaskContext` —— `task-store` 不 import `run-store`，因此 `run-store` 可以直接 import `getVisibleTaskContext` from `./task-store` 无环！确认：`task-store` 不 import `run-store`，`run-store` import `task-store` 安全）。读 Run 不可见任务 404 `TaskNotFoundError`；读单个 Run 先按 `run.task_id` 做可见任务校验，不可见返回 `RunNotFoundError` 404。

### 创建排队 Run（`createRunInTransaction` / `createRun`）
- 校验当前用户对任务可读且 `canEditProjectTasks`（创建执行任务需项目编辑权，viewer 不可发起 403；任务归档 404）。
- 惰性先 `sweepExpiredRunsForTask(db, taskId, nowIso)` 将已过期的 running Run 标 lost。
- 指定 `profileId`（必填）：profile 存在且属于该 workspace（否则 400 `invalid_agent_profile`）；`profile.enabled === 0` → 抛 `GuardRejectedError('agent_profile_disabled')` 422（停用禁止新 Run）；Bot `principal.status === 'active'`（非 active 400）。
- Bot 执行权限交集：Bot principal 必须能读取该任务所在项目（`canReadProject(db, project, profile.principalId)`），否则 `PermissionDeniedError('bot_lacks_project_access')`（403，不用管理员身份替 Bot 执行！）。
- 若该任务已存在活跃 Run → `GuardRejectedError('active_run_already_exists')` 422（数据库部分唯一索引兜底并发）。
- 插入 `status='queued', attempt=1, max_attempts=profile.max_attempts` 行，写 RunEvent（type `'status'`, message `'Run 已排队创建'`）+ `audit_event`/`outbox` `run.created`（topic `run.created`）。返回 `{ run }`。若 profile `claim_mode === 'auto_assign'` 仍创建为 queued（本地无 worker 守护自动拉取，面板提供领用/模拟执行操作）。

### 原子领用（`claimRun`）
- body `{ leaseTtlSeconds?, botPrincipalId? }`：调用者需为 active workspace 成员且能读任务（`loadVisibleTask` 非空）；若传 `botPrincipalId` 则必须等于 run 的 `bot_principal_id`（否则 403 `not_run_bot_principal`）。
- 在 `db.transaction` 内检查 `run.status === 'queued'`（否则抛 `GuardRejectedError('run_already_claimed')` 422 —— 重复 claim 拒绝），乐观 UPDATE `WHERE id=? AND status='queued' AND version=?` 将 status 改 `'running'`、生成新 `lease_token`（UUID）、`lease_expires_at = now + ttl`（TTL 默认 60，限制 5..600 秒，越界夹紧或 400 `invalid_lease_ttl` → 夹紧到 5..600 简单稳妥）、`started_at = COALESCE(started_at, now)`、`version+1`。
- 写 RunEvent `type: 'status'`（message `'Run 已被领用进入执行'`）、audit/outbox `run.claimed`。返回 `{ run: runToApi(updatedRow), leaseToken: newToken }`（**只有 claim 响应返回 leaseToken 原文**）。

### 租约过期清理（`sweepExpiredRuns`）
- `sweepExpiredRuns(db, taskId, nowIso)`：将该任务下 `status = 'running'` 且 `lease_expires_at IS NOT NULL AND lease_expires_at <= now` 的 Run 更新为 `status='lost'`、`ended_at=now`、`lease_token=NULL`、`version+1`，为每个写一条 `status` RunEvent（message `'租约到期未续期，Run 标记 lost'`）并给任务 owner 发 `failure` 或 `feedback` 通知（用 `kind: 'failure'` 标题 `执行失联（租约过期）：...`）。列表查询前调用使读到的状态一致。

### 心跳续租（`heartbeatRun`）
- body `{ leaseToken, progress?, step?, extendLeaseSeconds? }`：
  - run 不存在 404。
  - 若 `run.lease_token === leaseToken`（且 leaseToken 非空）但 `run.status === 'running'` 且租约已过期（`lease_expires_at <= now`）：同事务标记 run `'lost'` 并返回结果由 handler 输出 **422 `{ error: 'guard_rejected', reason: 'lease_expired', run }`**（续租失败标记 lost！）。若 run 已是 `'lost'` 即使重传相同 token 也直接返回 422 `lease_expired`。
  - 若 `leaseToken` 不匹配或 `run.status` 不是 `'running'`（已被取消/接管或进入其他状态）：不更新当前 Run，写一条 `is_stale = 1` 的 `late_result` 心跳存档事件，返回 `{ stale: true, run }`（200 `ok:false, stale:true` 由 handler 组装）。
  - 正常心跳：校验 progress 若传须 0–100 有限数（否则 400 `invalid_progress`）；延长 `lease_expires_at = now + (extendLeaseSeconds 默认 60 夹紧 5..600)`、更新 `last_heartbeat_at`、`progress`（若传）、`step`（若传）、`last_message`（若传 step 摘要可选不改 message 或更新 step 到 last_message？`last_message` 保留 report 消息，心跳更新 `step` 字段即可）、`updated_at`、`version+1`；同步更新关联 `agent_profile.last_heartbeat_at = now`（用于 profile `online` 判断！）；写一条 `'heartbeat'` RunEvent（message `'心跳续租'`）。返回 `{ ok: true, stale: false, run }`。

### 运行事件上报（`appendRunEvents`）与去重
- body 支持 `{ leaseToken, events: [...] }` 数组批量或单条 `{ leaseToken, type, message, eventId?, level?, payload? }`（handler 归一为数组，非数组且无 type 则 400 `invalid_events`）。每条 `type` 必填非空字符串 ≤ 32，`eventId` 可选非空字符串（未传服务端生成 UUID）。
- 有效租约判定：`run.lease_token !== null && run.lease_token === leaseToken && ACTIVE_RUN_STATUSES.includes(run.status) && lease_expires_at > now`。
  - **租约有效**：对每条 event 执行 `INSERT OR IGNORE INTO run_event ...`（`is_stale = 0`，`attempt = run.attempt`）—— 按 `(run_id, event_id)` 去重，`changes === 1` 计入 `inserted` 否则计入 `duplicates`；若 `type === 'progress'` 且 payload.progress 合法则同步 run.progress，更新 run `updated_at`、`last_heartbeat_at`（也更新 profile `last_heartbeat_at`）。返回 `{ ok: true, stale: false, inserted, duplicates, run }`（不强制 bump run.version 以免高频日志导致乐观锁频繁 409 —— RunEvent 追加用 `updated_at`/`last_heartbeat_at` 更新即可，状态变化接口才 bump `version`！这一点很重要：报告事件不使控制端 version 失效）。
  - **租约失效/不匹配/已终态**：晚到事件**不更新当前 run 状态或进度**，只写入 `is_stale = 1` 的存档 RunEvent（保留原 type 或记录原 type 于 payload，`type` 字段写原 type 但 `isStale=true` 且返回时 UI 标晚到；`UNIQUE(run_id, event_id)` 同样去重避免重发刷屏）并更新 `updated_at`？不更新 run `updated_at` 避免干扰活跃 Run 排序 —— 只写 `is_stale=1` 事件行，返回 `{ ok: false, stale: true, inserted, duplicates, run }`。

### Bot 汇报状态（`reportRunStatus`）
- body `{ leaseToken, status, message?, progress? }`：`status` 只允许汇报为 `'running'|'waiting_input'|'waiting_approval'|'paused'|'succeeded'|'failed'`（`queued`/`canceled`/`lost` 不可由 Bot 上报 — 否则 400 `invalid_report_status`）。
- 与事件相同的租约有效性判断：**失效/不匹配/已终态/租约过期但 token 不等** → 写一条 `is_stale = 1`、`type: 'late_result'` 的 RunEvent（`message` 存晚到汇报摘要，`payload` 存 `{ reportedStatus: input.status, ... }`）并返回 `{ stale: true, ok: false, run: runToApi(unchangedRow) }`（**晚到结果另存为历史不更新当前任务/Run**）。
- 租约匹配但已过期且 run 仍 active（如 running 过期）→ 先标 `lost` 并返回 422 `lease_expired`（同心跳过期语义）。
- 有效租约：校验当前 status → 目标 status 在合法转换表内：
  - 允许转换：`running` ↔ `waiting_input` / `waiting_approval`（双向等待与恢复）；`running/waiting_input/waiting_approval/paused` → `succeeded` 或 `failed`；`running` → `paused`（Bot 自己报告进入暂停也允许）；`queued` 不可 report（必须先 claim 进入 running）；`succeeded/failed` 不可再被 report（已是终态，租约也清空了会走 stale 分支）。不在映射内抛 `GuardRejectedError('invalid_run_transition:' + from + '->' + to)` 422。
  - 更新 run：`status`、`progress`（若传合法 0–100，终态 succeeded 自动置 100？保持传入或已有 progress 即可）、`last_message`（若传 message）、终态时 `ended_at = now` 且 `lease_token = NULL`、`lease_expires_at = NULL`、非终态时续期 `lease_expires_at`（保持活跃有租约）和 `last_heartbeat_at = now`，`version+1`。同步 profile `last_heartbeat_at`。
  - 写非 stale RunEvent `type: status==='failed' ? 'error' : 'status'`，`level: status==='failed' ? 'error' : 'info'`，`message` 为摘要。
  - **通知**：`status === 'failed'` → 用 `emitNotification` 发 `kind: 'failure'`（消息中心“失败/异常”分类！）给任务 `owner_id`（或 `triggered_by`，若触发者非 Bot 且非 actor Bot 自己——选择 recipient = task `owner_id` 或 `triggered_by`（若 owner 是 Bot 则发给 `triggered_by` 人类触发者，确保人类收到失败提醒）：挑一个有效人类收件人（优先 `task.owner_id` 若其 principal kind `'user'`，否则 `triggered_by` 若为 human）并传 `skipSelf: false`? Bot actorId 与人类 recipient 不同所以 skipSelf 默认不影响；dedupeKey `'run-failed:' + runId` 聚合多次通知按 run 独立）；`status === 'succeeded'` → 发 `kind: 'feedback'` 给触发人或人类负责人（标题 `Bot 执行已提交结果：<任务标题>`，body 提示可前往审核交付，dedupeKey `'run-succeeded:' + runId`）。**绝不更新 `task` 表的 status 列**（Run succeeded ≠ 业务完成）。

### 用户控制命令（`controlRun`）
- 权限：run 所属任务对用户可见（404 `RunNotFoundError` 若 run 不存在或任务不可见）且 `canEditProjectTasks`（403）。body `action` ∈ `'pause'|'resume'|'cancel'|'retry'|'takeover'`，`expectedVersion` 必填匹配 run.version（409 `VersionConflictError`）。
- `pause`：仅允许当前 `status === 'running'`（否则 422 `invalid_control_state`）。
  - 读 `agent_profile.control_caps_json.pause`：若为 `false`（adapter 不支持强制暂停）→ **不修改 run.status**，`version+1` 更新 `updated_at`，写一条 `type: 'control'` 的 RunEvent（`message: 'adapter 不支持强制暂停，已发送暂停请求待外部确认'`, `payload: { action: 'pause', adapterApplied: false, requested: true }`）→ 返回 `{ action: 'pause', applied: false, requested: true, message: 'adapter 不支持强制暂停，已发送暂停请求并明确状态', run }`。
  - 若支持 pause → `status: 'paused'`, version+1，写 RunEvent `control`（payload `{ action: 'pause', adapterApplied: true }`）→ 返回 `{ action: 'pause', applied: true, run }`。
- `resume`：当前 `'paused'`（否则 422 `invalid_control_state`）→ `'running'`，version+1，写 RunEvent，返回 `{ applied: true, run }`。
- `cancel`：当前属于 `ACTIVE_RUN_STATUSES`（否则 422 `invalid_control_state`）→ `'canceled'`、`ended_at: now`、`lease_token: NULL`、`lease_expires_at: NULL`、version+1（撤销租约），写 RunEvent `control`，返回 `{ applied: true, run }`。
- `takeover`（人工接管）：当前属于 `ACTIVE_RUN_STATUSES` → `'canceled'`、撤销 `lease_token` 与 `lease_expires_at`、`ended_at: now`、version+1，写 RunEvent `control`（`message: '人工接管，旧执行租约已撤销'`，payload `{ action: 'takeover', reason: body.reason }`），返回 `{ applied: true, revokedLease: true, run }` —— 旧 Bot 随后拿旧 token report 会命中 stale 分支写 `is_stale=1` 事件且不更新 Run/任务。
- `retry`（有界重试）：当前 `status` ∈ `'failed' | 'lost' | 'canceled'`（否则 422 `invalid_control_state`）→ 若 `run.attempt >= run.max_attempts` 抛 `GuardRejectedError('max_attempts_exceeded')` 422 → 否则检查同任务当前无其他 active Run（本 run 是终态本身不占 active 槽，若有其他 active Run 则部分唯一索引/预检抛 `active_run_already_exists` 422）→ 更新 `status: 'queued'`、`attempt = attempt + 1`、`lease_token: NULL`、`lease_expires_at: NULL`、`ended_at: NULL`、`progress: NULL`、`started_at: NULL`（新一轮重新计 started_at 于 claim 时）、version+1 → 写 RunEvent `control`（`message: '重试已重新排队 attempt ' + newAttempt`）→ 返回 `{ applied: true, run }`。

## 4. REST 接口汇总（根与 web-shell 双挂载）

- `GET / POST /api/v1/agent-profiles`
- `GET / PATCH /api/v1/agent-profiles/[id]`
- `GET / POST /api/v1/tasks/[id]/runs`（GET 返回 `{ runs, activeRun }`；POST 返回 201 `{ run }`）
- `GET /api/v1/runs/[id]`（返回 `{ run, events }`；支持 query `attempt` 过滤事件）
- `POST /api/v1/runs/[id]/claim`（200 `{ ok: true, run, leaseToken }`）
- `POST /api/v1/runs/[id]/heartbeat`
- `POST /api/v1/runs/[id]/events`
- `POST /api/v1/runs/[id]/report`
- `POST /api/v1/runs/[id]/control`

权限说明：Bot 侧动作（claim/heartbeat/events/report）要求调用者也是 active workspace 成员且对 Run 所属任务可读（演示环境无独立 Bot API Token 签发体系，但强校验 Bot 身份归属：`claim` 可选 `botPrincipalId` 必须等于 run 的 bot principalId，heartbeat/events/report 靠不可预测 `leaseToken` 作为执行凭据 + 调用者任务可见性），用户控制动作（profile 写与 run `control`、任务下新建 run）按 workspace 管理员/项目编辑权限控制。

新增 `AgentProfileNotFoundError`、`RunNotFoundError` 映射 404。

## 5. UI（Pactor 组件）任务详情 Run 面板

新组件 `TaskRunsPanel.tsx`（Pactor `Card/Button/Segmented/Badge/Tag/Input`），props `{ taskId: string; projectId?: string; fetcher?: FieldsFetcher; onTaskChanged?: () => void }`，挂载在详情关系面板之后、交付审核面板之前，`key={`runs-${selected.id}`}`。
- 加载数据：`GET /api/v1/tasks/{taskId}/runs`（runs + activeRun）与 `GET /api/v1/agent-profiles`（可用 profiles）。
- 顶部「新建与模拟执行」区：
  - 若无 profiles（或允许新选）：内联快捷注册演示 Bot：`Input ariaLabel="新Bot名称"`（默认占位 `'演示执行 Bot'`）+ `Button`「注册 Bot 到当前项目」→ `POST /api/v1/agent-profiles` body `{ name: botName, projectIds: [taskProjectId] }`（`projectId` 从 GET 任务接口或 props 获取），成功后刷新 profiles 提示「Bot 已注册并加入项目」。同时列出已有 profiles 用 `Segmented` 选择目标 profile（`data-testid="run-profile-segmented"`）。
  - `Button`「创建排队执行」→ `POST /api/v1/tasks/{taskId}/runs` `{ profileId: selectedProfileId }` → 刷新 run 列表提示「Run 已创建排队」。
  - 若最新/选中的 queued Run 存在，提供 `Button`「模拟执行一次」——在演示模式下用当前 actor 依次真实调用 API：`POST .../claim` 拿 `leaseToken` → `POST .../heartbeat`（progress 50）→ `POST .../events`（type `log` 带固定 eventId `demo-step-${Date.now()}` 演示事件）→ `POST .../report` `{ leaseToken, status: 'succeeded', message: '模拟执行完成，已提交结果待审核' }` → 刷新 run 列表并提示「模拟执行完成（任务业务状态不变，请审核交付）」。也可对 failed/lost Run 点 `重试` 后再模拟。此按钮明确命名体现是本地模拟，不假装外部 Bot 执行。
- Run 列表：每个 Run `<div data-run-id={r.id}>` 卡片（可用外层 div 或 Card）展示：
  - 状态 `Badge`（中文：排队中/运行中/等待输入/等待审批/已暂停/执行成功/执行失败/已取消/已失联）、`Bot 名称`、`attempt {r.attempt}/{r.maxAttempts}`、`adapter`、进度（有则显示 `进度 N%`）、`lastMessage`、租约到期时间。
  - 操作按钮（调 `POST .../control` 携带 `{ action, expectedVersion: r.version }` 后刷新列表，若响应 `applied === false` 显示后端 `message` 到提示/错误区域）：
    - `status === 'running'` 时显示「暂停」（profile 不支持时显示返回的 message 说明请求已记录）、「取消」、「接管」。
    - `status === 'paused'` 时显示「恢复」、「取消」。
    - 其他 active 状态显示「取消」。
    - 终态 `failed/lost/canceled` 且 `attempt < maxAttempts` 时显示「重试」（外层 `<span data-testid="retry-run-${r.id}">` 或直接按钮文本「重试」每行 within 定位）。
  - `Button`「查看事件」切换展开：调 `GET /api/v1/runs/${r.id}` 拿 `events` 渲染在 `<div data-run-events={r.id}>` 内（每条 `<div data-run-event-id={ev.id}>` 显示 `v?` attempt 标签、`type`、message、时间；`isStale` 时显示 `Tag text="晚到结果·未生效"` 或 `Badge` — 测试直接断言 `'晚到'` 或 `'未生效'` 文本可见）。

## 6. 测试策略与全链路验证
- 迁移 v11 测试（版本 `[1..11]`、count 11；三张表存在；同任务只能有一个 active Run 的部分唯一索引对 queued/running/paused 生效，终态后可新建；event `(run_id, event_id)` 唯一去重）。
- `run-store` 测试覆盖 spec 全部规则：
  - Bot 注册权限与自动建 Bot principal + 加项目成员；Bot 无项目读权限时建 Run 403（不借管理员身份）；disabled profile 建 Run 422 但既有 Run 可 drain 上报完成；同任务第二个 active Run 422。
  - claim 原子成功返回 leaseToken、重复 claim 422、非指定 botPrincipalId 403；API 列表/详情不泄露 leaseToken（断言 `run.leaseToken` undefined 且 `hasLease` true）。
  - 心跳续租更新 progress 与 profile `last_heartbeat_at`（`online: true`）；租约过期心跳标记 lost 且后续建 Run 可成功（lost 释放 active 槽位）。
  - 事件 `eventId` 去重（重发只插一次，duplicates 计数）且不 bump run.version（或按实现断言）；不匹配 lease 的事件写 `is_stale=1` 不改当前进度。
  - report succeeded 不改 `task.status_category`、发 feedback 通知；report failed 发 `failure` 通知；非法状态转换 422。
  - pause：profile `controlCaps.pause=false` 时 `applied:false, requested:true` 且 run.status 仍 `'running'`；`pause=true` 时变 `'paused'` 再 resume。
  - cancel 撤销租约后旧 token report 变 stale；takeover 后旧 lease report 写晚到事件不改当前 run；retry 递增 attempt 重新 queued 且达到 `max_attempts` 后拒绝 `max_attempts_exceeded`。
- 路由测试（双端 HTTP 闭环、web-shell 401/登录通过、权限 403/404、乐观锁 409）。UI jsdom 测试（无 Bot 时一键注册、建 Run、模拟执行闭环按钮调用 claim→heartbeat→events→report 后任务状态不变提示、pause unsupported 提示、retry、查看事件含晚到标记）。全量验证与 Chrome E2E（注册 Bot 到项目 → 建 Run → 模拟执行成功（任务业务状态不变）→ 建另一个 Run 使其失败看 failure 消息通知与重试上限 → 模拟 adapter pause=false → 截图目检）。
