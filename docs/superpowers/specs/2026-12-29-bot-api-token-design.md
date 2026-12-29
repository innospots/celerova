# Bot 独立可撤销 scoped API Token 设计

**Goal:** 按文档 [694]（Bot 使用独立可撤销 scoped API token、服务端识别 principal、secret 散列保存、校验 workspace/资源关系/action scope）与 [796]（run.claim/run.heartbeat/run.report 等按 Bot 权限暴露），让外部 Bot 无需人类 session cookie 即可凭 `Authorization: Bearer <token>` 独立执行；无 Bot Token 的人类会话与模拟面板路径完全保持兼容。

## 1. 数据模型（Migration v12）
表 `bot_api_token`（`migrateToV12`，name `'012-bot-api-tokens'`）：
- `id TEXT PRIMARY KEY`（`btok_<16hex>`）
- `workspace_id TEXT NOT NULL`
- `principal_id TEXT NOT NULL`（Bot principal）
- `agent_profile_id TEXT NOT NULL`（关联 `agent_profile.id`）
- `name TEXT NOT NULL`
- `token_hash TEXT NOT NULL UNIQUE`（secret 的 SHA-256 hex；**绝不存明文**）
- `token_prefix TEXT NOT NULL`（前 12 位如 `celbot_ab12cd3`，仅供识别展示）
- `scopes_json TEXT NOT NULL DEFAULT '["run.claim","run.heartbeat","run.events","run.report"]'`
- `status TEXT NOT NULL DEFAULT 'active'`（`'active' | 'revoked'`）
- `expires_at TEXT`（可空=不过期）
- `last_used_at TEXT`
- `created_by TEXT NOT NULL`、`created_at TEXT NOT NULL`、`revoked_at TEXT`
- 索引 `(workspace_id, agent_profile_id, status)`、`(workspace_id, principal_id)`。

迁移版本测试更新为 `[1..12]`、count `12`。

## 2. `bot-token-store.ts`
常量 `BOT_TOKEN_SCOPES = ['run.claim', 'run.heartbeat', 'run.events', 'run.report'] as const`。
- `botTokenToApi(row)`：输出 `{ id, workspaceId, principalId, agentProfileId, name, tokenPrefix, scopes, status, expiresAt, lastUsedAt, createdBy, createdAt, revokedAt }` —— **绝不包含 `tokenHash` / `token_hash` / secret**。
- `issueBotToken(db, { workspaceId, actorId, profileId, name?, scopes?, ttlDays?, nowIso? })`：
  - 仅 workspace `owner/admin`（否则 `PermissionDeniedError('workspace_admin_required')`）；profile 存在且属于该 workspace（否则 `AgentProfileNotFoundError` 404）；对应 principal 为 active bot。
  - `name` 默认 `'默认执行凭证'`，非空 ≤ 60 字；`scopes` 若传须为 `BOT_TOKEN_SCOPES` 的非空子集（去重）否则 `ValidationError('invalid_token_scopes')`；`ttlDays` 若传为 1–365 正整数否则 `ValidationError('invalid_token_ttl')`。
  - secret = `'celbot_' + 24 字节随机 hex`（总长 55 字符）；sha256 hex 存 `token_hash`；`expires_at = now + ttlDays*86400s`（传了 `ttlDays` 时）。
  - 写 audit/outbox `bot_token.issued`（payload 只含 tokenId/prefix/scopes，不含 secret/hash 也可含 hash 但无必要——不含）。
  - 返回 `{ token: botTokenToApi(row), secret }`（**仅此一处返回明文 secret**）。
- `listBotTokens(db, { workspaceId, profileId? })` → `botTokenToApi[]`（按 `created_at DESC`）。
- `revokeBotToken(db, { workspaceId, tokenId, actorId, nowIso? })`：
  - 仅 owner/admin；token 不存在或跨 workspace 抛 `ValidationError` 或 404（用新 `BotTokenNotFoundError` 映射 404）。
  - 若已 `revoked` 幂等返回当前 `token`（不重复写 audit）；否则置 `status='revoked', revoked_at=now`，写 audit/outbox `bot_token.revoked`。
- `authenticateBotToken(db, rawSecret: string, nowIso?: string)`：
  - 非空字符串 → sha256 查 `token_hash`；不存在或 `status !== 'active'` → 返回 `null`。
  - `expires_at !== null && expires_at <= now` → 返回 `null`（过期视同未认证 401）。
  - 对应 principal 必须 `status='active'` 且在该 token 的 workspace 有 membership → 否则 `null`。
  - 更新 `last_used_at = now`（不改其他字段）；返回 `{ tokenId, principalId, workspaceId, scopes }`。

## 3. Bot Token 请求解析与执行接口接入
### `src/modules/server/bot-auth.ts`
`resolveBotTokenFromRequest(request, db?): BotTokenResolution`：
- 取 `Authorization: Bearer <secret>`（scheme 大小写不敏感）或 `x-bot-token` 头；都为空 → `{ kind: 'none' }`。
- 有值则调 `authenticateBotToken`：返回 `null` → `{ kind: 'invalid', status: 401, body: { error: 'unauthenticated' } }`（**绝不回落到 session 或默认用户**）；有效 → `{ kind: 'ok', auth: { tokenId, principalId, workspaceId, scopes } }`。

### `run-handlers.ts` 四个 Bot 方法扩展可选第 3 参 `opts?: { botAuth?: BotTokenAuthContext }`
- `handleClaimRun`、`handleHeartbeatRun`、`handleAppendEvents`、`handleReportRun`。
- 若 `opts.botAuth` 存在：
  1. **scope 检查**：claim 需 `run.claim`、heartbeat 需 `run.heartbeat`、events 需 `run.events`、report 需 `run.report`；缺 scope 返回 403 `{ error: 'forbidden', reason: 'token_scope_missing', scope }`。
  2. **Run 归属与 workspace 检查**：读 Run 行（不存在 404 `RunNotFoundError`）；`run.bot_principal_id !== botAuth.principalId` → 403 `token_principal_mismatch`；`run.workspace_id !== botAuth.workspaceId` → 403 `token_workspace_mismatch`。
  3. 执行 `authError`（Bot principal active + 在该 workspace 有 membership）。
  4. 调 store 函数时传 `actorId = botAuth.principalId`（审计与 RunEvent 记录 Bot 自身 principal）。`claim` 时强制 `botPrincipalId = botAuth.principalId`。
- 无 `botAuth` 走原逻辑不变。

### 双端路由修改（8 个 Bot 动作文件 + 3 个 Token 管理路由 ×2）
- 修改现有 `claim / heartbeat / events / report` 各 2 端路由：
  - 先 `const tokenRes = resolveBotTokenFromRequest(request);`（内部使用 `getDefaultTaskDatabase()`）。
  - `tokenRes.kind === 'invalid'` → 直接返回对应 401。
  - `tokenRes.kind === 'ok'` → **不再要求人类 cookie**（web-shell 也放行独立外部 Bot），调 `getRunHandlersForActor(tokenRes.auth.principalId).handleXxx(..., { botAuth: tokenRes.auth })`。
  - `tokenRes.kind === 'none'` → 完全走原有 session/`getShellHandlersForRequest` 逻辑。
- Token 管理接口（人类 session 鉴权，管理员权限在 store 校验）：
  - `GET / POST /api/v1/agent-profiles/[id]/tokens`（`getBotTokenHandlersForActor` → `handleListTokens(profileId)` 200 `{ tokens }` / `handleIssueToken(profileId, body)` 201 `{ token, secret }`）。
  - `DELETE /api/v1/bot-tokens/[id]`（`handleRevokeToken(tokenId)` 200 `{ token }`）。
  - 共 3 路径 ×2 = 6 个新路由文件；`BotTokenNotFoundError` 加入 `toErrorResult` 404。

## 4. UI（`TaskRunsPanel` 凭证管理折叠区）
- 在 Bot 选择区下方加 `<Button text="管理 Bot 执行凭证" ...>` 切换 `showTokens`；展开时拉取 `GET /api/v1/agent-profiles/${effectiveProfileId}/tokens`。
- 表单：`Input ariaLabel="Token名称"`（默认 `'执行凭证'`）+ 4 个 Pactor `Checkbox`（`label="run.claim"` 等 `value` checked state，`onChange` 更新集合，至少选一个才能提交）+ `Button`「签发 Token」。
- 签发成功后把 `secret` 渲染在 `<code data-testid="issued-bot-secret">` 并提示「明文仅此一次展示，请立即保存」；清空或切 profile 时清除显示的 secret；同时刷新列表。
- Token 列表每项 `<div data-token-id={t.id}>`：显示 `tokenPrefix`、scopes（逗号连接）、状态（有效/已吊销 Tag）、过期时间（有则显示），`status === 'active'` 时提供「吊销」按钮（`DELETE /api/v1/bot-tokens/${t.id}` 后刷新列表）。

## 5. 测试与验证
- 迁移 v12 测试 + `bot-token-store` 测试（哈希落库无明文、api 输出无 hash、scope/ttl 校验、权限、过期拒绝、吊销幂等、principal disabled 拒绝、last_used_at 更新）。
- 路由测试覆盖：无 cookie 纯 `Authorization: Bearer` 在根与 web-shell 两端完成 claim→heartbeat→report；错误/过期/已吊销 token 即使带 admin cookie 也 401；scope 不足 403 `token_scope_missing`；跨 Bot Run 操作 403 `token_principal_mismatch`；人类 session 无 token 原有行为与模拟面板不受影响；GET token 列表/详情无 hash/secret；非管理员签发/吊销 403。
- UI jsdom 测试（签发显示一次 secret、scope checkbox 至少一项、吊销按钮）。
- 全量测试/构建、真实库备份副本迁移 v12 验证与哈希校验、Chrome E2E（UI 签发受限 token → 外部脚本无 cookie 验证 scope 拦截 → UI 吊销 → 401 → UI 签发全量 token → 外部无 cookie 完成 claim/heartbeat/report succeeded 闭环 → 截图目检 → 清理）。
