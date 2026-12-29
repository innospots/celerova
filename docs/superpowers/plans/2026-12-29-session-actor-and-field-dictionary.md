# Session Actor Binding and Field Dictionary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 将 HTTP 请求身份绑定到 session 对应的 `principal`（避免请求间串号），并在 SQLite 落地字段字典（FieldDefinition / FieldOption / TypeField），实现任务自定义字段按类型绑定与值类型校验、索引投影和自定义字段过滤/排序/分组。

**Architecture:** 在现有 `runTaskMigrations` 上新增 v3 迁移（字典 3 表 + 索引表多值主键重建 + 演示登录用户 `u-1` 初始化）。新建 `field-store.ts`（字典 CRUD、TypeField 绑定、值校验、索引同步、动态 QueryFieldPolicy）与 `field-handlers.ts`，接入任务创建/更新事务。新建无 Next 依赖的 `session-actor.ts` 解析 cookie session，路由通过 `default-handlers.ts` 的按 actor 工厂在共享 `db` 上每次请求新建轻量 handler（闭包固定 actorId，无并发串号）。

**Tech Stack:** TypeScript、Next.js 16 App Router Route Handlers、better-sqlite3、Vitest、`@celerova/task-core` QuerySpec 编译器。

## Global Constraints

- 存储只用本地 SQLite（better-sqlite3），不回退到内存 Mock。
- **严禁执行任何 `git add` / `git commit` / `git reset` 等 git 写操作**（覆盖 writing-plans 默认 commit 步骤）；所有任务步骤在文件系统与测试层面完成。
- 保留仓库既有未提交/未跟踪前端文件，不清理、不覆盖无关改动。
- Next.js 16：动态路由 `context.params` 为 `Promise`；根路由开启 `cacheComponents: true`，根 `src/app/api/**` 路由文件**不得**导出 `runtime` 或 `revalidate`。
- `better-sqlite3` 不能绑定 boolean 参数：布尔字段写入 `value_num` (1/0) 与 `value_text` (`'true'`/`'false'`)，布尔自定义字段查询策略用 `value_text` 列 + `valueType: 'enum'`（过滤值 `'true'`/`'false'`）。
- 遵循 TDD：每个行为先写失败测试并确认 RED，再写最小实现到 GREEN。
- 根应用 `src/` 代码不依赖 `apps/web-shell` 内部文件；web-shell 路由为可被 Vitest 直接 import，使用相对路径引用 `src/backend/task-handlers` 中的请求级辅助函数，且**不**在根路由中修改 web-shell 原有 `export const runtime = "nodejs"`（仅根新路由不加 runtime 导出）。

## Identity & Field Semantics (locked decisions)

- Session cookie：`pactor_demo_session`，演示登录（`apps/web-shell` `admin/admin123`）写入值为 `'admin'`，映射到 principal `'u-1'`（name `'演示管理员'`）。
- v3 迁移幂等初始化（`INSERT OR IGNORE` / 不存在才插）：`u-1` principal（active）、`ws-default` membership（role `'admin'`）、`proj-default` project_member（role `'admin'`）。保留 `u-demo-1`（默认 actor、默认项目 owner）兼容既有 API 与测试。
- 身份解析规则：
  - Cookie 含非空 `pactor_demo_session`：映射成功 → 该 actorId；无法映射 → 401 `{ error: 'unauthenticated' }`（不回退到默认高权限 actor）。
  - 无 session cookie：
    - 根应用路由（`src/app/api/**`）：回退到 `process.env.TASK_ACTOR_ID || DEFAULT_ACTOR_ID`（根应用无登录端点，兼容既有路由测试）。
    - web-shell 路由（`apps/web-shell/src/app/api/tasks/**`、`apps/web-shell/src/app/api/v1/**`）：返回 401 `{ error: 'unauthenticated' }`。
  - 不信任客户端任意传入的 `x-actor-id` 头。
- 字段字典契约（与 `FieldDefinitionView` / `FieldDefinitionDraft` 对齐）：
  - `valueType`：`'text' | 'markdown' | 'enum' | 'number' | 'boolean' | 'date' | 'datetime' | 'user' | 'url'`；`cardinality`：`'single' | 'multiple'`。
  - `fieldId`（`field_def.id`）：正则 `^[A-Za-z][A-Za-z0-9_]{0,63}$`，创建后不可变，也是 `task.data` 的键。
  - `key`：语义键，工作空间内唯一；`label` 展示名（API 同时输出 `label` 与 `name: label`）。
  - `valueType` 创建后锁定：PATCH 传入不同 `valueType` → `ValidationError('field_value_type_locked')`（400）。`key`、`fieldId` 同样不可改。
  - 枚举值 `field_option`：`id`（optionId，稳定）、`value`（稳定字符串，存储在 `data[fieldId]` 中，同字段唯一）、`label`、`colorToken`、`sortOrder`、`active`。更新选项按 `value` 匹配（或显式 `optionId`）：只允许改 `label`/`colorToken`/`sortOrder`/`active` 与新增选项，不允许改已有选项的 `value`。停用（`active=false`）不删除历史值。
  - 生命周期 `lifecycle`：`'active' | 'archived'`（PATCH `lifecycle: 'archived'` 或 `status: 'archived'` 归档字段）。字段只有逻辑归档，不物理删除。
- 任务自定义字段写入规则（`task.data`，先经 `RESERVED_DATA_KEYS` 过滤）：
  - `data` 中每个 key 必须在 `field_def` 中存在，否则 `ValidationError('unknown_field:' + key)`；`lifecycle !== 'active'` 拒绝写入（`field_archived`）。
  - TypeField 绑定：若 `(workspace_id, type_id)` 在 `type_field` 中**已有至少一行**绑定，则写入的字段必须有对应绑定行，否则 `field_not_bound_to_type`；若该类型**没有任何** `type_field` 行，则允许工作空间内任意 active 字段（避免未配置绑定的类型被意外锁死）。归档字段不会自动从 `type_field` 删除，但写入会被 `field_archived` 拒绝。
  - 默认值与必填：创建时未提供的字段若 `default_value_json` 非 null 则填入默认值；`type_field.required = 1` 时，创建校验所有必填绑定（考虑默认值），更新仅校验本次 patch 涉及的必填字段，值为 `null`/`undefined`/`''`/`[]` 视为缺失 → `required_field_missing:<fieldId>`。
  - 值校验（更新只校验本次 patch 的 key）：`text/markdown/url` 为 string（`maxLength` 若配置则限制）；`number` 为有限 number 且满足 `min`/`max`；`boolean` 为 boolean；`date` 为合法 `YYYY-MM-DD`；`datetime` 为可解析 ISO 时间字符串；`user` 为工作空间 active 成员 principalId（`getWorkspaceRole` 非空）；`enum` 为存在的 option `value`，且新赋值的 option 必须 `active = 1`（若该值等于 `existingData[fieldId]` 中已有值——如停用前已存的历史值——允许保留）。
  - `cardinality: 'multiple'` 要求数组并去重；单值字段传数组拒绝。
- 索引表 `task_field_value_index` v3 重建：`PRIMARY KEY (task_id, field_id, value_key)`，单列 `value_key = ''`，多值每个元素一行 `value_key = String(item)`（天然去重）；`upsertFieldIndexValues` 改为先按 `(task_id, field_id)` 删除再插入非空值（null/空数组只删不插）。`task-store` 在 create/update 中对本次写入的自定义字段 keys 调 `upsertFieldIndexValues`，不影响 `fieldIndex` 里的 `ownerId` 等行。
- 自定义字段查询：`buildCustomQueryFieldPolicies(db, workspaceId)` 为 `lifecycle='active' AND cardinality='single'` 的字段生成 `QueryFieldPolicy`（`column` 为针对 `task_field_value_index` 的标量子查询，fieldId 已受正则约束无注入风险；`contexts` 按 `capabilities.filter/sort/group` 生成；boolean 用 `value_text` + `enum`；多值字段本期不开放 group/sort 以免分组口径错误，不进 contexts 或仅允许 filter 中明确的标量上下文——本期直接只为单值字段生成策略）。`handleQuery` 每次调用将 `deps.fields` 与动态策略合并传给 `compileQuerySpec`。
- 字段管理权限：读字段字典/绑定需当前 workspace 活跃成员（`authError` 校验）；写字段字典与绑定需 workspace role `owner` 或 `admin`（否则 `PermissionDeniedError` → 403）。写操作写 `audit_event` 与 `outbox`（`field.created` / `field.updated` / `type_field.updated`）。

---

### Task 1: Migration v3 与演示 session 身份初始化

**Files:**
- Modify: `src/modules/store/migrations.ts`
- Test: `tests/migrations-and-organization.test.ts`（更新版本断言并新增 v3 用例）

**Interfaces:**
- Produces: `FIELD_VALUE_TYPES` 无关，纯 SQL 表：`field_def`、`field_option`、`type_field`；`task_field_value_index` 含 `value_key` 且 PK `(task_id, field_id, value_key)`；principal `u-1` 存在且 `getWorkspaceRole(db,'u-1','ws-default')==='admin'`、`getProjectRole(db,'proj-default','u-1')==='admin'`。

- [x] **Step 1: 更新迁移测试并新增失败测试（RED）**
  - 原断言 `versions.map(...)` 改为 `[1, 2, 3]`，`again.c` 改为 `3`。
  - 新增用例：旧库升级后 `task_field_value_index` 可向同一 `(task_id, field_id)` 插入两个不同 `value_key` 行；`u-1` 的 principal status 为 `'active'`、workspace role `'admin'`、默认项目角色 `'admin'`；重复 `runTaskMigrations` 幂等且 `u-1` 不重复。
- [x] **Step 2: 运行 `pnpm vitest run tests/migrations-and-organization.test.ts` 确认失败**
- [x] **Step 3: 实现 `migrateToV3` 并加入 `MIGRATIONS`（version 3, name `'003-field-dictionary-and-demo-session'`）**
  - 建 `field_def`（`id` PK、`workspace_id`、`key`、`label`、`description`、`value_type`、`cardinality`、`scope` 默认 `'workspace'`、`lifecycle` 默认 `'active'`、`default_value_json` 可空、`settings_json` 默认 `'{}'`、`capabilities_json` 默认 `'{}'`、`version` 默认 1、`created_at`、`updated_at`，`UNIQUE(workspace_id, key)`）。
  - 建 `field_option`（`id` PK、`field_id`、`value`、`label`、`color_token`、`sort_order` 默认 0、`active` 默认 1、`created_at`、`updated_at`，`UNIQUE(field_id, value)`），索引 `idx_field_option_field(field_id, sort_order)`。
  - 建 `type_field`（`workspace_id`、`type_id`、`field_id`、`required` 默认 0、`sort_order` 默认 0、`visibility` 默认 `'visible'`、`created_at`、`updated_at`，PK `(workspace_id, type_id, field_id)`），索引 `idx_type_field_field(workspace_id, field_id)`。
  - 重建 `task_field_value_index`（新建 `task_field_value_index_v3` → `INSERT ... SELECT task_id, field_id, '', value_text, value_num` → `DROP` 旧表 → `ALTER TABLE ... RENAME TO task_field_value_index` → 重建 `idx_task_field_text`、`idx_task_field_num`）。
  - `INSERT OR IGNORE` 初始化 `u-1` principal / membership / project_member（`project_member` 用 `INSERT ... SELECT ... WHERE EXISTS (SELECT 1 FROM project WHERE id = 'proj-default')`）。
- [x] **Step 4: 更新 `upsertFieldIndexValues`（`src/modules/store/sqlite-store.ts`）适配新 PK 与多值/布尔/null 语义**，再跑测试确认 GREEN。

### Task 2: 字段字典 store、值校验、TypeField 绑定与动态查询策略

**Files:**
- Create: `src/modules/store/field-store.ts`
- Test: `tests/field-store.test.ts`

**Interfaces:**
- Produces（后续任务依赖这些精确签名）:
  - `FIELD_VALUE_TYPES: readonly FieldDefValueType[]`，类型 `FieldValueType = FieldDefValueType`（`'text'|'markdown'|'enum'|'number'|'boolean'|'date'|'datetime'|'user'|'url'`）
  - `interface FieldDefinitionRecord { id: string; workspaceId: string; key: string; label: string; description: string; valueType: FieldValueType; cardinality: 'single'|'multiple'; scope: string; lifecycle: 'active'|'archived'; defaultValue: unknown; settings: Record<string, unknown>; capabilities: Record<string, boolean>; version: number; createdAt: string; updatedAt: string }`
  - `interface FieldOptionRecord { id: string; fieldId: string; value: string; label: string; colorToken: string | null; sortOrder: number; active: boolean }`
  - `interface TypeFieldBinding { fieldId: string; typeId: string; required: boolean; sortOrder: number }`
  - `createFieldDefinition(db, input: { workspaceId: string; actorId: string; fieldId?: string; key?: string; label?: string; name?: string; description?: string; valueType: FieldValueType; cardinality?: 'single'|'multiple'; defaultValue?: unknown; settings?: Record<string, unknown>; capabilities?: Record<string, boolean>; options?: Array<{ value: string; label: string; colorToken?: string; sortOrder?: number; order?: number; active?: boolean; optionId?: string }> }): FieldDefinitionRecord`
  - `updateFieldDefinition(db, input: { workspaceId: string; actorId: string; fieldId: string; expectedVersion?: number; label?: string; name?: string; description?: string; valueType?: string; key?: string; lifecycle?: 'active'|'archived'; status?: 'active'|'archived'; defaultValue?: unknown; settings?: Record<string, unknown>; capabilities?: Record<string, boolean>; options?: Array<{ optionId?: string; value: string; label?: string; colorToken?: string; sortOrder?: number; order?: number; active?: boolean }> }): FieldDefinitionRecord`
  - `getFieldDefinition(db, workspaceId: string, fieldId: string): { record: FieldDefinitionRecord; options: FieldOptionRecord[] } | null`（`fieldId` 也支持按 `key` 查找？不支持，保持按 id 精确查找，简单明确）
  - `listFieldDefinitions(db, workspaceId: string, opts?: { includeArchived?: boolean }): Array<{ record: FieldDefinitionRecord; options: FieldOptionRecord[] }>`
  - `fieldToApi(entry: { record: FieldDefinitionRecord; options: FieldOptionRecord[] }): Record<string, unknown>`（含 `fieldId, id, key, name, label, description, valueType, cardinality, scope, lifecycle, status: lifecycle, defaultValue, settings, capabilities, options: [{ optionId, id, value, label, colorToken, order, sortOrder, active }], version, createdAt, updatedAt`）
  - `setTypeFieldBindings(db, input: { workspaceId: string; typeId: string; actorId: string; bindings: Array<{ fieldId: string; required?: boolean; sortOrder?: number }> }): void`（全量替换该类型绑定；校验每个 fieldId 属于该 workspace，重复 fieldId 抛 `ValidationError`）
  - `getTypeFieldBindings(db, workspaceId: string, typeId: string): TypeFieldBinding[]`
  - `canManageFieldDictionary(db, workspaceId: string, actorId: string): boolean`（role `owner`/`admin` 且 principal active）
  - `validateCustomDataForTask(db, input: { workspaceId: string; typeId: string; customData: Record<string, unknown>; existingData?: Record<string, unknown>; isCreate: boolean }): Record<string, unknown>`（返回完整合并后的自定义字段 map，校验规则见上）
  - `buildCustomQueryFieldPolicies(db, workspaceId: string): QueryFieldPolicy[]`

- [x] **Step 1: 写 `tests/field-store.test.ts`（覆盖创建枚举字段与 optionId 稳定性、禁止改 valueType、停用枚举保留历史值但拒绝新赋值、未知字段 400、多值去重与索引多行、TypeField 绑定限制与必填/默认值、自定义字段 filter/sort/group SQL 查询、user 字段成员校验、非管理员写权限拒绝）**
- [x] **Step 2: 运行 `pnpm vitest run tests/field-store.test.ts` 确认 RED（模块不存在）**
- [x] **Step 3: 实现 `src/modules/store/field-store.ts`**
- [x] **Step 4: 运行测试确认 GREEN**

### Task 3: 任务写入接入字段校验与索引、动态查询策略、字段 REST handler 与路由

**Files:**
- Create: `src/modules/server/field-handlers.ts`
- Modify: `src/modules/store/task-store.ts`、`src/modules/server/task-handlers.ts`、`src/modules/server/default-handlers.ts`
- Create routes (root，不加 `runtime` 导出):
  - `src/app/api/v1/fields/route.ts`（`GET` 列表，`POST` 新建）
  - `src/app/api/v1/fields/[id]/route.ts`（`GET` 详情含 `typeBindings` 列表可选、`PATCH` 更新）
  - `src/app/api/v1/task-types/[typeId]/fields/route.ts`（`GET` 某类型字段绑定、`PUT` 全量设置绑定）
- Test: `tests/field-routes-and-task-validation.test.ts`，更新 `tests/task-crud-handlers.test.ts` 中 `riskLevel` 先注册字段

**Interfaces:**
- `createFieldHandlers(deps: { db: TaskDatabase; actor?: { actorId?: string; workspaceId?: string } })` → `{ handleListFields, handleCreateField, handleGetField, handleUpdateField, handleGetTypeFields, handleSetTypeFields }`，每个 handler 返回 `HandlerResult`（与 task/project handler 一致的 `{ status, body }`），入口做 principal active + workspace membership 校验（与 `project-handlers.ts` 的 `authError` 一致），写权限额外检查 `canManageFieldDictionary`（403 `{ error: 'forbidden', reason: 'field.manage.forbidden' }`）。
  - `handleGetTypeFields(typeId)` body `{ typeId, bindings: [{ fieldId, required, sortOrder, field: <FieldApi> }] }`
  - `handleSetTypeFields(typeId, body)` 接收 `{ bindings: [{ fieldId, required?, sortOrder? }] }`，返回同 GET。
- `default-handlers.ts` 新增：
  - `getTaskHandlersForActor(actorId: string): TaskHandlers`
  - `getProjectHandlersForActor(actorId: string): ProjectHandlers`
  - `getFieldHandlersForActor(actorId: string): FieldHandlers`
  - 原 `getDefaultTaskHandlers()` / `getDefaultProjectHandlers()` 保留签名（内部委托给 `ForActor(defaultActorId)`，缓存逻辑保留以避免破坏现有测试的 `__celerovaTaskHandlers` 清理逻辑）。

- [x] **Step 1: 写失败测试并运行确认 RED**
  - 任务创建带未注册 `data.foo` → 400；创建合法枚举/多值字段 → 201 且 `data[fieldId]` 返回、索引行数正确；PATCH 改自定义字段 → 200 且 version+1；PATCH 传非绑定字段 → 400。
  - `handleQuery` 用自定义枚举字段 `eq` / `groupBy` 与数字字段 `gte` 过滤/分组成功；未声明 capabilities.group 的字段 group → 403 `query_policy`。
  - 路由层：`POST /api/v1/fields`（`u-demo-1`）201，`GET /api/v1/fields` 200，普通成员（如新建 `u-member` 后请求）`POST /api/v1/fields` 403；`PUT /api/v1/task-types/Bug/fields` 设置绑定后创建 Bug 写未绑定字段 → 400，写绑定字段 → 201。
- [x] **Step 2: 实现 `field-handlers.ts`、`task-store.ts` 接入 `validateCustomDataForTask` + `upsertFieldIndexValues`、`task-handlers.ts` 动态字段合并与 `default-handlers.ts` 工厂，以及 3 组根路由文件。**
- [x] **Step 3: 跑测试确认 GREEN；更新 `tests/task-crud-handlers.test.ts` 使 `riskLevel` 通过 `createFieldDefinition` 预注册后跑通全量 `pnpm test`。**

### Task 4: Session → actor 绑定与 web-shell 镜像路由

**Files:**
- Create: `src/modules/server/session-actor.ts`
- Modify: 根 `src/app/api/v1/**`（5 个文件 + 新增字段 3 个）与 `src/app/api/tasks/{query,commands}/route.ts`、web-shell `src/app/api/v1/**`（5 个文件 + 镜像字段 3 个）与 `apps/web-shell/src/app/api/tasks/{query,commands}/route.ts`、`apps/web-shell/src/backend/task-handlers.ts`
- Test: `tests/session-actor-routes.test.ts`

**Interfaces:**
- `session-actor.ts`（纯函数，无 Next 依赖）：
  - `SESSION_COOKIE_NAME = 'pactor_demo_session'`
  - `parseCookieHeader(header: string | null): Record<string, string>`
  - `resolveRequestActorId(request: Request, mode: 'session-or-default' | 'session-required', defaultActorId?: string): { ok: true; actorId: string } | { ok: false; result: HandlerResult }`
- `apps/web-shell/src/backend/task-handlers.ts` 新增（内部 `syncDbPath()` 后调根 `default-handlers` 的 `get*ForActor`）：
  - `getShellHandlersForRequest(request: Request): { ok: true; task: ReturnType<typeof getTaskHandlersForActor>; project: ReturnType<typeof getProjectHandlersForActor>; field: ReturnType<typeof getFieldHandlersForActor> } | { ok: false; result: { status: number; body: unknown } }`（内部用 `mode: 'session-required'`）
- 根路由改为从 `@/modules/server/default-handlers` 调 `get*ForActor`，配合 `resolveRequestActorId(request, 'session-or-default')`；若 `result.ok === false` 直接返回其 `result`。
- web-shell 路由改用相对路径 import 辅助函数（确保 Vitest 不依赖 `@/`→web-shell 映射即可直接 import 路由 handler 测试）：
  - 例：`apps/web-shell/src/app/api/v1/tasks/route.ts` 用 `import { getShellHandlersForRequest } from "../../../../backend/task-handlers";`
  - 所有 handler 返回值统一 `Response.json(res.body, { status: res.status })`。
  - 保留 web-shell `src/app/api/tasks/query/route.ts` 与 `commands/route.ts` 原有的 `export const runtime = "nodejs"`；根新路由不导出 `runtime`。

- [x] **Step 1: 写 `tests/session-actor-routes.test.ts`（RED）**
  - `resolveRequestActorId`：`Cookie: pactor_demo_session=admin` → `'u-1'`；伪造 `x-actor-id: u-other` 无效；`pactor_demo_session=unknown` → 401；无 cookie 时 `session-required` → 401、`session-or-default` → 默认 actor。
  - 根 `POST /api/v1/tasks` 无 cookie 创建任务 `createdBy === 'u-demo-1'`；带 `Cookie: pactor_demo_session=admin` 创建任务 `createdBy === 'u-1'`；带无效 cookie → 401。
  - web-shell `POST /api/tasks/query` 无 cookie → 401；带 `Cookie: pactor_demo_session=admin` → 200 且能看到默认项目种子数据；web-shell `POST /api/v1/tasks` 带 admin cookie → 201 `createdBy === 'u-1'`。
  - 并发隔离：`Promise.all` 同时以 `u-demo-1`（无 cookie 根请求）和 `u-1`（admin cookie）调用，各自 `createdBy` 不串号。
- [x] **Step 2: 运行 Vitest 确认 RED**
- [x] **Step 3: 实现 `session-actor.ts`、扩展 `apps/web-shell/src/backend/task-handlers.ts` 并改写根与 web-shell 全部相关路由（含 3 个 web-shell 字段镜像路由）**
- [x] **Step 4: 运行 Vitest 确认 GREEN**

### Task 5: 全量验证、构建与真实 HTTP 冒烟

- [x] **Step 1: `pnpm test`、`pnpm typecheck`、`cd apps/web-shell && pnpm exec tsc --noEmit`、`cd packages/task-app && pnpm exec tsc --noEmit -p tsconfig.json`、`pnpm build` 全绿**
- [x] **Step 2: 用备份副本验证真实 `.data/tasks.sqlite` 升级到 v3 保留 7 条种子任务且 `u-1` 就位（不直接改真实 `.data/tasks.sqlite`）**
- [x] **Step 3: 在 `apps/web-shell` 用隔离 `TASK_DB_PATH=/tmp/...` 起 `next dev` 做真实 HTTP 冒烟：无 cookie 401、`/api/auth/login` 登录拿 cookie 后创建字段 → 绑定类型 → 建带自定义字段任务 → 按自定义字段过滤 → PATCH 更新与归档任务，结束后关闭服务并删除临时文件**
- [x] **Step 4: 检查 `git status` 无多余临时产物，计划文档复选框标为完成，向用户汇报**
