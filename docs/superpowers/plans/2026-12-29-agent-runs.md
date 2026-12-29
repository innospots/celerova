# AgentProfile & Run Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按 spec `docs/superpowers/specs/2026-12-29-agent-runs-design.md` 实现 AgentProfile、Run 九态与租约、RunEvent 去重与晚到隔离、控制命令与通知、REST 双端路由与详情 Pactor Run 面板。

**Constraints:**
- 严禁 git 写操作；根新路由不导出 `runtime`；web-shell 用 `getShellHandlersForRequest` + `path.relative` 由 Python `os.path.relpath` 自动生成路由；TDD 先 RED 后 GREEN。
- `run-store.ts` 可运行时 import `task-store`（`getVisibleTaskContext`）、`organization-store`、`agent-profile-store`（type/函数只读查询）与 `notification-store`（`emitNotification`）——这些模块均不 import `run-store`，无循环。`agent-profile-store.ts` 只用 `organization-store`/`errors`。
- 使用 `setProjectMember` 加入 Bot 到项目时确认其签名参数（`{ projectId, principalId, role, createdAt?, now? }` —— 查看 `organization-store.ts` 第 89 行确认签名后调用）。

### Task 1: Migration v11 三表与错误类
- `migrations.ts` v11 建 `agent_profile`、`run`（含 `idx_run_active_unique` 部分唯一索引）、`run_event`（含 `UNIQUE(run_id, event_id)`）。
- `tests/migrations-and-organization.test.ts` 版本改 `[1..11]`、count 11；新增 `tests/run-migration.test.ts`（部分唯一索引 active 冲突、终态释放、eventId 去重约束）→ RED → GREEN。
- `errors.ts` 加 `AgentProfileNotFoundError`、`RunNotFoundError`，`task-handlers.ts` `toErrorResult` 映射 404。

### Task 2: `agent-profile-store.ts` 与 `run-store.ts`
- `agent-profile-store.ts`：`createAgentProfile`（含自动建 bot principal + workspace member + 可选 projectIds 成员设置，先验证 projectIds 管理权再写事务）、`updateAgentProfile`、`getAgentProfileById`、`listAgentProfiles(db, { workspaceId, nowIso? })`（附 `skills, controlCaps, online, activeRunCount, enabled: boolean` 的 API 对象或由 `agentProfileToApi` 转换）、`agentProfileToApi(entry, nowIso?)`。
- `run-store.ts` 按 spec 实现全部函数：`createRun`、`claimRun`、`heartbeatRun`（返回 `{ outcome: 'ok'|'stale'|'expired', run, stale?: boolean }` 供 handler 映射状态码）、`appendRunEvents`、`reportRunStatus`（返回 `{ stale: boolean, run }`）、`controlRun`（返回 `{ action, applied, requested?, message?, revokedLease?, run }`）、`listTaskRuns(db, { taskId, actorId, nowIso? })`（内部先 sweep 过期并返回 `{ runs: runToApi[], activeRun: runToApi | null }`）、`getRunDetail(db, { runId, actorId, nowIso?, attempt? })`（返回 `{ run: runToApi, events: runEventToApi[] }`）、导出 `runToApi`/`runEventToApi`（均不含 `leaseToken`）。内部 API 返回统一 camelCase 对象便于测试和 handler 透传。
- 时间注入：各函数支持可选 `nowIso?: string` 参数（默认 `new Date().toISOString()`），测试过期租约直接传固定 nowIso 非常方便且不依赖真实 sleep！
- Tests `tests/run-store.test.ts`（覆盖 spec 全部规则）→ RED → 实现 → GREEN。

### Task 3: Handlers、工厂与 18 个双端路由文件
- `src/modules/server/agent-run-handlers.ts`（一个文件导出 `createAgentProfileHandlers({ db, actor })` 与 `createRunHandlers({ db, actor })` 两个工厂，或分两个文件均可——分两个文件 `agent-profile-handlers.ts` 和 `run-handlers.ts` 更清晰）。所有接口先 `authError`（principal active + workspace membership 401/403），参数/乐观锁校验后调 store 并用 `toErrorResult` 映射错误；`heartbeat` 按 store outcome 映射 `{ ok:true, run }` 200、`{ ok:false, stale:true, run }` 200、`{ error:'guard_rejected', reason:'lease_expired', run }` 422。`events` 返回 `{ ok: !stale, stale, inserted, duplicates, run }`（stale 时 HTTP 200）。`report` stale 返回 HTTP 200 `{ ok: false, stale: true, run }`。
- 工厂 `getAgentProfileHandlersForActor`、`getRunHandlersForActor` 加入 `default-handlers.ts`；`getShellHandlersForRequest` 返回加 `agentProfile` 和 `run`。
- 9 个路径 ×2 = 18 个路由文件（用 Python 字典模板循环生成，写前 `path.relative` 计算）：
  - `api/v1/agent-profiles/route.ts`（GET/POST）、`[id]/route.ts`（GET/PATCH）
  - `api/v1/tasks/[id]/runs/route.ts`（GET/POST）
  - `api/v1/runs/[id]/route.ts`（GET）
  - `api/v1/runs/[id]/claim/route.ts`、`heartbeat/route.ts`、`events/route.ts`、`report/route.ts`、`control/route.ts`（全部 POST）
- Test `tests/run-routes.test.ts`（含 claim 响应有 leaseToken 而 GET 列表/详情无 leaseToken、伪造越权与乐观锁、web-shell 401）→ RED → 实现 → GREEN。

### Task 4: `TaskRunsPanel` UI 与详情挂载
- Create `packages/task-app/src/frontend/components/TaskRunsPanel.tsx`（全 Pactor 组件；`projectId` 通过内部 `GET /api/v1/tasks/{taskId}` 获取以便“注册 Bot 到当前项目”使用）。模拟执行按钮用 async 函数依次真实调 claim → heartbeat → events → report 并每步检查响应状态（若 claim 非 200 抛错展示 reason），成功后 reload 列表。错误统一一个 `role="alert"`。
- Modify `TaskBoardView.tsx` 挂载在 `TaskRelationsPanel` 后、`TaskReviewPanel` 前（`key={`runs-${selected.id}`}`）。给既有 3 个看板测试 mock 补 `/runs` 与 `/agent-profiles` GET 返回空数组（放在 throw 前兜底 GET 即可）。
- Test `packages/task-app/tests/task-runs-panel.test.tsx` → RED → 实现 → GREEN。

### Task 5: 全量构建、备份迁移 v11 与 Chrome E2E
- 全量测试/类型/模块打包/两端生产构建（exit 0）；真实库备份迁移 v11 验证与哈希校验。
- 隔离临时库 Chrome E2E：详情注册演示 Bot 到当前项目 → 创建排队 Run → 模拟执行一次完成（验证任务业务状态没变、收到结果通知）→ 创建第二个 Run 用 API 让其失败（验证消息中心 failure 通知与 retry 按钮递增 attempt）→ 用不支持 pause 的 profile 验证暂停返回 applied=false 提示 → 截图目检并清理全部临时产物。
