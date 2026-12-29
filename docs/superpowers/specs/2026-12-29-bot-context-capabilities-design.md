# Bot 执行上下文最小化裁剪与 GET /capabilities 能力查询设计

**Goal:** 落实文档 [628]/[694]（外部 Agent 只获得完成当前任务必要内容、日志脱敏、按 Bot 权限暴露）与 [810]（`GET /capabilities`），在拉取与重读上下文中提供经过字段级权限裁剪的安全上下文，并提供双端能力发现接口。

## 1. `bot-context-store.ts`（新模块，不运行时依赖 `run-store`，避免循环）
导出：
- `buildBotTaskFields(db, taskRow: TaskTableRow): BotTaskFields`（返回 `{ id, title, code, projectId, priority, description, goal, inputs, acceptanceCriteria, customFields, fieldLabels, contextMeta }`）：
  - `goal = description.trim() || title`；`inputs`、`acceptanceCriteria` 沿用现有提取规则（数组/字符串兼容）。
  - **自定义字段最小暴露裁剪**：
    - 读取 `field_def` 中该 workspace `lifecycle = 'active'` 的字段（解析 `settings_json`），以及 `type_field` 中该任务 `type_id` 的绑定 `visibility`。
    - `data_json` 中**只收录能匹配到 active `field_def`（键为 `id` 或 `key`）的键**，其余未在字段字典注册的内部键一律省略。
    - 字段满足任一排除条件即**不输出其值到 `customFields`**，并计入 `contextMeta.omittedFieldCount`：
      1. `settings.sensitive === true`（敏感字段）；
      2. `settings.botReadable === false`（显式禁止 Bot 读取）；
      3. 当前任务类型在 `type_field` 上的绑定 `visibility === 'hidden'`。
    - 通过检查的字段写入 `customFields`（保留 `data_json` 原键），并在 `fieldLabels` 中给出 `{ [原键]: field.label }` 供外部 Bot 理解业务语义。
    - `contextMeta` 只包含 `{ omittedFieldCount: number }`（纯计数，不泄露被省略字段名或值）。
- `getRunExecutionContext(db, { runId, actorId }): { runRow: RunTableRow; task: BotTaskFields }`：
  - Run 不存在或任务对 `actorId` 不可见（`getVisibleTaskContext` 为 null）→ 抛 `RunNotFoundError`（404）。

## 2. 接入点
- `claimNextRun` 的 `taskClaimResult.task` 改用 `buildBotTaskFields(db, ctx.row)` 生成基础字段（含 `customFields` / `fieldLabels` / `contextMeta`），`allowedActions` 照旧按 token scopes 计算；导出 `deriveAllowedActions` 供 capabilities 复用（行为与既有测试完全兼容，仅新增字段）。
- 新接口 `GET /api/v1/runs/[id]/context`（双端各 1 个路由文件）：
  - 带 Bot Token：需 token 持有 `run.claim / run.heartbeat / run.events / run.report` **任一** scope（否则 403 `token_scope_missing`），且 Run 属于该 token 的 `principal_id`（否则 403 `token_principal_mismatch`），再查 `getRunExecutionContext`；`actorId` 传 Bot principalId。
  - 人类 session：走标准 `authError` + `getRunExecutionContext`（内部已校验任务可见性 404）。
  - handler `run-handlers.ts` 加 `handleGetRunContext(runId, opts?: { botAuth? })` → 200 `{ run: runToApi(row), task: { ...taskFields, allowedActions: deriveAllowedActions(scopes) } }`。
- 新接口 `GET /api/v1/capabilities`（双端各 1 个路由文件）：
  - 鉴权与上文一致（Bot Token 有效返回 Bot 视角；无效 token 401；无 token 走人类 session 鉴权并校验 active principal 与 workspace membership）。
  - 新建 `capabilities-handlers.ts`（或并入轻量 handler）返回 200：
    ```json
    {
      "apiVersion": "v1",
      "platform": "celerova",
      "features": { "tasks": true, "customFields": true, "labels": true, "savedQueries": true, "navigation": true, "comments": true, "notifications": true, "milestones": true, "reviews": true, "relations": true, "agentRuns": true, "botTokens": true, "claimNext": true },
      "agentRun": {
        "statuses": ["queued","running","waiting_input","waiting_approval","paused","succeeded","failed","canceled","lost"],
        "activeStatuses": ["queued","running","waiting_input","waiting_approval","paused"],
        "controlActions": ["pause","resume","cancel","retry","takeover"],
        "claimModes": ["manual","auto_assign"],
        "botScopes": ["run.claim","run.heartbeat","run.events","run.report"],
        "lease": { "defaultTtlSeconds": 60, "minTtlSeconds": 5, "maxTtlSeconds": 600, "expiredStatus": "lost" },
        "adapters": [{ "id": "external-pull", "capabilities": { "pull": true, "control": ["pause","resume","cancel"] } }]
      },
      "caller": { "kind": "bot" | "user", "principalId": "...", "tokenId?": "...", "scopes": [...], "allowedActions": [...] }
    }
    ```

## 3. 测试与验证
- store 测试：普通注册自定义字段输出到 `customFields` 与 `fieldLabels`；`sensitive:true`、`botReadable:false`、`type_field.visibility='hidden'` 三种字段值与标签均被省略且 `omittedFieldCount` 计数正确；未注册进字段字典的内部 `data` 键不泄露；`getRunExecutionContext` 对无权限用户 404。
- 路由测试：`GET /runs/[id]/context` Bot token（任一 scope 可用、跨 Bot 403、缺 scope 403）与人类 session（无权限 404）；`GET /capabilities` 双端 Bot token（`caller.kind='bot'`、`scopes`/`allowedActions` 正确）与人类 session、无 session shell 401、无效 Bearer 401。
- 全量测试/tsc/双端 build、真实库哈希不变确认、Chrome E2E（注册带敏感字段与业务字段的任务 → 外部 Bot token 拉取 claim-next 上下文验证敏感字段被裁剪、业务字段可见且带 label → 用 token 调 `/api/v1/capabilities` 查看 scopes/allowedActions → 页面详情截图与清理）。
