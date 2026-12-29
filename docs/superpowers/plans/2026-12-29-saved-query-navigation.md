# SavedQuery & Navigation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 spec `docs/superpowers/specs/2026-12-29-saved-query-navigation-design.md` 实现 SavedQuery + NavigationEntry 后端、双端路由、看板左侧 Pactor 导航面板并完成全量与浏览器验证。

**Global Constraints:**
- 严禁 git 写操作；根新路由不导出 `runtime`；web-shell 路由用 `getShellHandlersForRequest` + `path.relative` 精确相对路径；TDD 先 RED 后 GREEN。
- `saved-query-store.ts` 可运行时 import `task-core`（`compileQuerySpec`）与 `field-store`（`buildCustomQueryFieldPolicies`）和 `label-store`/`organization-store`；`saved-query-handlers.ts` 可 import `createTaskHandlers`（不循环）。`POC_QUERY_FIELDS`/`POC_SEARCH_COLUMNS` 来自 `./query-fields`；`DEFAULT_SCHEME`/`PRESET_SCHEMES_BY_TYPE` 来自 `./presets`。

### Task 1: Migration v8 与 404 错误类
- v8 建 `saved_query`（含 `UNIQUE(workspace_id, owner_id, name)`）与 `navigation_entry`（含 `version` 与 `UNIQUE(workspace_id, owner_id, kind, ref_id, field_id)`）两表及常用索引。
- `tests/migrations-and-organization.test.ts` 版本改 `[1,2,3,4,5,6,7,8]`，count 8；新增 `tests/saved-query-migration.test.ts`（两表与联合唯一约束）→ RED → GREEN。
- `errors.ts` 加 `SavedQueryNotFoundError`、`NavigationEntryNotFoundError`；`task-handlers.ts` `toErrorResult` 映射 404。

### Task 2: `saved-query-store.ts`（CRUD、健康度、范围与结构校验）
- 在 `task-handlers.ts` 导出 `buildWorkspaceQueryFields(db, workspaceId)`（返回 `[...depsFields/POC_QUERY_FIELDS, ...buildCustomQueryFieldPolicies(db, workspaceId)]` 的纯辅助函数，参数传 base fields：`export function getEffectiveQueryFields(db, workspaceId, baseFields = POC_QUERY_FIELDS)` —— `task-handlers` import `POC_QUERY_FIELDS` from `./query-fields` 用于默认值）。
- `src/modules/store/saved-query-store.ts`：
  - 类型 `SavedQueryRecord`、`SavedQueryHealth { valid, issues: string[] }`
  - `serializeSavedQuery(db, record, actorId): Record<string, unknown>`（含 `id, name, icon, ownerId, share, projectIds, filter, sort, groupBy, defaultView, layout, version, createdAt, updatedAt, health, canEdit: record.ownerId === actorId`）
  - `createSavedQuery(db, input)` / `updateSavedQuery(db, input)` / `deleteSavedQuery(db, { id, actorId, workspaceId, expectedVersion })`（删除时顺带删除本人 `kind='savedQuery' AND ref_id=id` 的固定项）
  - `getVisibleSavedQuery(db, workspaceId, id, actorId): SavedQueryRecord | null`（本人或 team 同空间且本人是 workspace active member——若 actor 被禁用 getWorkspaceRole 为 null 则拒绝）
  - `listSavedQueries(db, { workspaceId, actorId, scope?: 'all'|'mine'|'team' })`
  - `evaluateSavedQueryHealth(db, record): SavedQueryHealth`
  - 创建/更新结构校验：先剥离 label 过滤与 labelIds groupBy 后 `compileQuerySpec`，把抛出的 `TypeError/RangeError/QueryPolicyError` 统一转 `ValidationError('invalid_saved_query:' + reason)`（400）方便测试明确；name/share/defaultView/projectIds/sort/groupBy 类型不合法抛对应 ValidationError；重名捕获 UNIQUE 或预查抛 `saved_query_already_exists`；写 `audit_event` 与 `outbox`。
- Test `tests/saved-query-store.test.ts`（覆盖个人/团队可见性、非 owner 不能改删、currentUser 无关存储保存者、健康度检测字段归档/枚举停用/标签归档/project 失效、非法 AST 保存 400、重名 400、版本冲突）→ RED → GREEN。

### Task 3: Navigation store 与 SavedQuery/Navigation handlers + 双端路由
- `src/modules/server/saved-query-handlers.ts`：`createSavedQueryHandlers({ db, actor })` 含 `handleListSavedQueries(query?)`, `handleCreateSavedQuery(body)`, `handleGetSavedQuery(id)`, `handleUpdateSavedQuery(id, body)`, `handleDeleteSavedQuery(id, body)`, `handleExecuteSavedQuery(id, body)`（health 失效返回 422 `{ error: 'guard_rejected', reason: 'saved_query_invalid', issues }`；有效则合并 `projectIds` 条件与 overrides `limit/offset/groupKey`（校验类型）用当前 `actorId` 建 `createTaskHandlers` 执行 `handleQuery`）。
- `src/modules/store/navigation-store.ts` 或在 `src/modules/server/navigation-handlers.ts` 内实现 store 操作（推荐单独 `src/modules/store/navigation-store.ts` 纯数据操作 + `navigation-handlers.ts` 编排解析与维度值查询）：
  - `pinNavigationEntry(db, { workspaceId, actorId, kind, refId?, fieldId?, title?, defaultView? })` 校验三类 ref 可见性/字段合法（dimension 字段需 filter context 或为 `'labelIds'`），幂等 upsert，返回 `{ entry, created }`。
  - `updateNavigationEntry` / `deleteNavigationEntry`（仅本人 owner，他人 404；expectedVersion 校验）。
  - `listNavigationEntries`（本人按 sort_order 排序）。
  - `handleListNavigation`（解析目标：`broken` 与 `resolvedLabel`、savedQuery health 附带）；`handleGetDimensionValues(fieldId)`（校验 group context 或 labelIds → 当前 actor `createTaskHandlers(...).handleQuery({ groupBy: [fieldId] })` 返回 `{ fieldId, groups }`）。
- 工厂 `getSavedQueryHandlersForActor`、`getNavigationHandlersForActor` 加到 `default-handlers.ts`；`getShellHandlersForRequest` 返回加 `savedQuery`、`navigation`。
- 12 个路由文件（根 6 + shell 6）：路径用 node `path.relative` 预先计算 shell 的 import 前缀。
  - `api/v1/saved-queries/route.ts`（GET/POST）、`[id]/route.ts`（GET/PATCH/DELETE）、`[id]/execute/route.ts`（POST）
  - `api/v1/navigation/route.ts`（GET/POST）、`[id]/route.ts`（PATCH/DELETE）、`dimension-values/route.ts`（GET）
- Tests `tests/saved-query-routes.test.ts` 与 `tests/navigation-routes.test.ts` → RED → 实现 → GREEN（全量 `pnpm test` 不回归）。

### Task 4: 前端 utils + `SavedQueryNavPanel` + `TaskBoardView` 集成
- `packages/task-app/src/frontend/saved-query-utils.ts`（纯函数）+ `packages/task-app/tests/saved-query-utils.test.ts`。
- `packages/task-app/src/frontend/components/SavedQueryNavPanel.tsx`（props `{ activeFilter?: FilterAstNode; activeSort?: QuerySortItem[]; onApplySpec: (spec: { filter?: FilterAstNode; sort?: QuerySortItem[] }) => void; onOpenMilestone?: () => void; fetcher?: FieldsFetcher }`）+ jsdom 测试 `packages/task-app/tests/saved-query-nav-panel.test.tsx`（mock fetcher 覆盖 `/saved-queries*` 与 `/navigation*`）。面板内所有功能按钮用 Pactor `Button`、输入 `Input ariaLabel`、勾选 `Checkbox`、共享 `Segmented`、状态 `Badge`/`Tag`、容器 `Card`、空态 `Empty`。
- 修改 `TaskBoardView.tsx`：左栏 `<SavedQueryNavPanel>` + 右栏原内容（最外层 `data-testid="task-board-view"` 保持在最外 div）；`appliedSavedSpec` state 与 `extraFilter`/`sort` 合并；提供 `onApplySpec` 设置状态并提示已应用（或收到 filter/sort 更新 state）。加/改测试验证应用保存筛选后 `/api/tasks/query` body filter 包含应用的条件。

### Task 5: 全量构建、备份迁移 v8 与 Chrome E2E
- 全量测试、typecheck、task-app `build:module`、根与 web-shell `pnpm build`（exit 0）。
- 真实 `.data` 备份迁移 v8 校验（版本 1..8，7 种子，原库哈希不变）。
- 隔离临时库 Chrome E2E：登录 admin → 看板标签筛选或高优先级筛选 → 左侧保存当前筛选为团队过滤标签并固定 → 左侧固定导航点击该项应用 → 固定「优先级」维度并展开点击「高」值过滤任务 → 通过设置页或 API 新建自定义枚举字段并保存过滤标签，再停用该枚举选项 → 面板显示「配置失效」，点击应用被拒绝展示原因 → API 验证非成员共享数据不泄露与 `currentUser` 隔离 → 截图目检与清理。
