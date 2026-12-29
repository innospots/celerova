# Bot 拉取式 claim-next 原子领取与 taskClaimResult 设计

**Goal:** 按文档 [577]（外部 Bot 拉取获得 Run 和租约）、[795]（`POST /agent/runs/claim`）、[813]（`taskClaimResult` 上下文）与 [796]（`allowedActions` 按 Bot 权限暴露），支持外部 Bot 凭 token 轮询拉取自己名下排队 Run，或人类管理员按 profile 代领下一个排队任务。

## 1. 接口与权限
- 路由（根与 web-shell 双端各 2 个）：
  - `POST /api/v1/agent/runs/claim`（主路径，对齐文档命名空间）
  - `POST /api/v1/runs/claim-next`（别名，Next 静态段优先于 `/runs/[id]`）
- 请求体（JSON 可空对象）：
  - Bot Token 模式（带 `Authorization: Bearer` 或 `x-bot-token`）：必须有 `run.claim` scope（缺则 403 `token_scope_missing`）。只能领**该 token 对应 `principal_id`** 名下的排队 Run，忽略 body 中任何伪造的 `botPrincipalId`/`profileId`（只可选接受 `projectId` 限定项目与 `leaseTtlSeconds`）。
  - 人类会话模式（无 token）：标准 `authError` + 任务编辑权限（`canEditProjectTasks`），**必须传 `profileId`**（否则 400 `invalid_agent_profile`），代该 profile 的 Bot 领取。
- 响应：
  - 有可领任务：HTTP 200 `{ ok: true, claimed: true, taskClaimResult }`。
  - 当前队列无可领任务：HTTP 200 `{ ok: true, claimed: false, taskClaimResult: null }`（适合外部 Bot 轮询，不用 404/409 噪声）。

## 2. `claimNextRun` store 规则（`run-store.ts`）
- 候选 Run 条件（按 `created_at ASC, rowid ASC` FIFO）：
  - `run.bot_principal_id = 目标 botPrincipalId` 且 `status = 'queued'`、同 workspace；
  - 关联任务 `archived_at IS NULL`、项目 `status = 'active'`，若传 `projectId` 须等于该项目；
  - 关联 profile `enabled = 1`（停用的 profile 暂停派发新活）；
  - **Bot 自身当前仍可读取该任务所在项目**（`getVisibleTaskContext(db, taskId, botPrincipalId)` 非空，防止 Bot 被移出项目后仍领旧任务）；人类代领模式下还要求人类对任务 `canEditProjectTasks`（无编辑权候选跳过；若人类对所有项目都无编辑权返回空）。
- 原子领取：在 `db.transaction` 内按 FIFO 取最多 50 个候选逐个乐观更新（`UPDATE ... WHERE id=? AND status='queued' AND version=?`），只有 `changes === 1` 才算领到，遇并发被抢继续试下一个，直到成功一条或耗尽候选。
- 成功写入：新 `lease_token`（UUID）、`lease_expires_at = now + ttl`（默认 60，夹紧 5–600 秒）、`status='running'`、`started_at` 首次记录、`version+1`，写 `RunEvent`（`type='status'`, message `'Run 已被 claim-next 原子领用'`）与 `audit_event`/`outbox` `run.claimed`（payload `via: 'claim-next'`）。

## 3. `taskClaimResult` 结构（对齐 [813] 并附凭据）
- 顶层：`{ taskId, runId, attempt, leaseExpiresAt, leaseToken, run: RunDto（不含 token） }`。
- `task` 字段：
  - `id, title, code, projectId, priority, description`
  - `goal`：`task.description` 非空时取 `description.trim()`，否则取 `title`
  - `inputs`：从任务 `data_json` 的 `inputs` 数组映射（字符串项 → `{ ref: item }`，对象项原样保留）；非数组默认 `[]`
  - `acceptanceCriteria`：`data_json` 的 `acceptanceCriteria`（数组过滤非空字符串；字符串按 `\n` 拆非空行；亦兼容 `acceptance_criteria` 键）；无则 `[]`
  - `allowedActions`：按 token scopes 派生（无 token 人类模式给全部 5 项）：
    - scope `run.report` → `'run.report'`, `'artifact.submit'`, `'feedback.request'`
    - scope `run.events` → `'run.events'`
    - scope `run.heartbeat` → `'run.heartbeat'`
    - 均按固定顺序去重输出。

## 4. UI（`TaskRunsPanel` 小入口）
- 在「创建排队执行」旁（有 profiles 时）增加 `Button`「拉取领取下一个 Run」：调用 `POST /api/v1/agent/runs/claim` body `{ profileId: effectiveProfileId }`（人类代领模式）：
  - 返回 `claimed: true`：刷新列表并提示 `已拉取领取下一个 Run（进入运行中）`。
  - 返回 `claimed: false`：提示 `当前没有可领取的排队 Run`。

## 5. 测试与验证
- store 测试覆盖 FIFO、`claimed:false`、projectId 限定、停用 profile 跳过、Bot 失去项目访问权后跳过、跨 token scopes 的 `allowedActions` 映射、goal/inputs/acceptanceCriteria 提取与乐观锁不重复领。
- 双端路由测试覆盖 Bot token 无 cookie 拉取、非 `run.claim` scope 403、不替别人领、人类 `profileId` 模式与 400、web-shell 无 cookie 无 token 401、别名路由。
- jsdom 测试按钮调用与提示。
- 全量测试/tsc/双端构建 + 真实库哈希不变确认 + Chrome E2E（UI 点按钮代领 → 外部无 cookie 用仅 `run.claim` scope token 调 `/api/v1/agent/runs/claim` 拉走下一个排队任务并验证 `taskClaimResult` 字段与 `allowedActions` 限制 → 再拉返回 `claimed:false` → 截图目检 → 清理）。
