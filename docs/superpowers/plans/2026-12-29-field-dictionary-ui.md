# Field Dictionary UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `/tasks/settings` 落地字段字典与类型绑定管理界面，在 `/tasks/board` 落地按字典/绑定渲染的新建任务与详情自定义属性编辑。

**Architecture:** `task-app` 模块内新增纯映射工具 + `TaskFieldsSettings` 组件，扩展 `TaskBoardView`；后端补充只读 `GET /api/v1/members`。组件通过 `fetcher` 注入便于 jsdom 测试；构建 `task-app` dist-module 并在 `web-shell` 重新 assemble。

**Tech Stack:** React 19、TypeScript、`@pactor-app/blocks`（`FieldDefinitionEditor`、`MetaFieldInput`）、Vitest + jsdom + `@testing-library/react`、Next.js 16。

## Global Constraints

- 严禁任何 git 写操作（`git add` / `git commit` 等）。
- 不删除或覆盖用户未提交的其他改动；保留 `settings.page.yaml` 原有 `StatusSchemeDesigner` 与 `FieldAccessMatrix`。
- 根 `src/app/api/**` 新路由不得导出 `runtime` / `revalidate`（`cacheComponents: true`）；动态参数 `context.params` 为 Promise（本路由无动态段）。
- web-shell 路由复用 `getShellHandlersForRequest(request)` 做 session 401 校验；web-shell 路由使用相对路径 import backend。
- TDD：每个单元先写测试确认 RED 再实现到 GREEN。

### Task 1: 工作空间成员只读接口 `GET /api/v1/members`

**Files:**
- Modify: `src/modules/store/organization-store.ts`（`listWorkspaceMembers`）
- Create: `src/modules/server/member-handlers.ts`（`createMemberHandlers`）
- Modify: `src/modules/server/default-handlers.ts`（`getMemberHandlersForActor` / 可选缓存）
- Create: `src/app/api/v1/members/route.ts`、`apps/web-shell/src/app/api/v1/members/route.ts`（web-shell 用 `getShellHandlersForRequest` 或直接 `resolveRequestActorId` mode `session-required`）
- Test: `tests/workspace-members.test.ts`

- [x] Step 1: 写失败测试：`listWorkspaceMembers` 只返回 ws 内 active principal（不含 `disabled` 成员与其他 workspace 成员）；根 `GET /api/v1/members` 无 cookie 200 且含 `u-1`/`u-demo-1`；web-shell `GET /api/v1/members` 无 cookie 401、带 `pactor_demo_session=admin` 200 且返回 `{ members: [{ id, name, kind, role }] }`。注意 `getShellHandlersForRequest` 目前返回 `{ task, project, field }`，扩展返回 `member: getMemberHandlersForActor(resolved.actorId)` 后在成员路由调用 `shell.member.handleListMembers()`。
- [x] Step 2: 跑 `pnpm vitest run tests/workspace-members.test.ts` 确认 RED。
- [x] Step 3: 实现 store 查询（`SELECT p.id, p.name, p.kind, m.role FROM membership m JOIN principal p ON p.id = m.principal_id WHERE m.workspace_id = ? AND p.status = 'active' ORDER BY p.id`）、member handler（复用 `authError` + `toErrorResult` 模式）、`default-handlers` 工厂与两个路由（根不导出 `runtime`）。
- [x] Step 4: 确认测试 GREEN。

### Task 2: 字段字典 UI 纯映射工具

**Files:**
- Create: `packages/task-app/src/frontend/field-dictionary-utils.ts`
- Test: `packages/task-app/tests/field-dictionary-utils.test.ts`

**Interfaces (Produces):**
- `export interface FieldOptionApi { value: string; label: string; colorToken?: string | null; order?: number; active?: boolean; optionId?: string }`
- `export interface FieldApiRecord { fieldId: string; key: string; label: string; name?: string; description?: string; valueType: MetaFieldValueType; cardinality?: 'single'|'multiple'; lifecycle?: string; settings?: { unit?: string; precision?: number; emptyLabel?: string; [k: string]: unknown }; capabilities?: Record<string, boolean>; options?: FieldOptionApi[]; version?: number }`
- `export interface TypeBindingItem { fieldId: string; required?: boolean; sortOrder?: number }`
- `export function fieldApiToView(field: FieldApiRecord): FieldDefinitionView`
- `export function fieldApiToDraft(field: FieldApiRecord): FieldDefinitionDraft`
- `export function draftToFieldPayload(draft: FieldDefinitionDraft): Record<string, unknown>`
- `export function fieldsForTaskType(typeId: string, fields: FieldApiRecord[], bindings: TypeBindingItem[] | undefined): Array<{ field: FieldApiRecord; required: boolean }>`（`bindings` 为 undefined 时返回全部 active 字段；为 `[]` 时也返回全部 active 字段——与后端“无绑定行则不限制”一致；`bindings` 非空时按数组顺序过滤 active 并附 `required`）
- `export function buildCreateCustomData(values: Record<string, unknown>): Record<string, unknown>`（剔除 `undefined` 与 `''`，保留 `false` 和非空数组；空数组保留？剔除空数组 `[]` 以免空多选覆盖默认值——明确：剔除 `undefined`、`''`、空数组 `[]`，保留 `null`？创建时用户未触碰的 key 不在 values 中；显式清空传 `undefined` 也会被剔除，因此 `values` 里出现的 `null` 也剔除，保留 `false` 和非空数组/非空字符串/有限数字）

- [x] Step 1: 写 `field-dictionary-utils.test.ts` 覆盖上述函数边界（停用 option 保留 `active: false` 供 `MetaFieldInput` 置灰；`fieldsForTaskType` 三种情况；`buildCreateCustomData` 保留 `false` 和 `0`，剔除 `''`/`undefined`/`null`/`[]`）。
- [x] Step 2: 运行 `pnpm vitest run packages/task-app/tests/field-dictionary-utils.test.ts` 确认 RED。
- [x] Step 3: 实现 `field-dictionary-utils.ts`。
- [x] Step 4: 确认 GREEN。

### Task 3: `TaskFieldsSettings` 组件接入设置页

**Files:**
- Create: `packages/task-app/src/frontend/components/TaskFieldsSettings.tsx`
- Modify: `packages/task-app/module/client.ts`（注册 `TaskFieldsSettings`）
- Modify: `packages/task-app/src/backend/pages/yaml/task-app/settings.page.yaml`（body Flex children 首位加入 `{ type: TaskFieldsSettings }`，保留原有两个子块）
- Test: `packages/task-app/tests/field-settings.test.tsx`（`// @vitest-environment jsdom`）

**Interfaces:**
- `export function TaskFieldsSettings(props?: { fetcher?: typeof fetch })`: 默认用 `globalThis.fetch`（包装 `(input, init) => fetch(input, init)` 避免 this 绑定问题）。
- `data-testid` / 稳定可访问选择器约定（测试与验收依赖）：
  - 根容器 `data-testid="task-fields-settings"`
  - 字段列表行 `data-field-row={fieldId}`，每行按钮 `编辑 {label}` 与 `归档`/`恢复`（或 `aria-label`）
  - 快捷类型按钮：`data-quick-type="enum-single" | "enum-multiple" | "text" | "number" | "date" | "user"`，文本分别为 单选、多选、文本、数字、日期、人员；另有 `新增属性` 按钮（默认 text 草稿）
  - 语义 key 输入：`aria-label="field-key"`（仅新建草稿可编辑，编辑已有字段时 disabled 显示现有 key）
  - 新建草稿初始 `fieldId` 用模块内递增/随机生成符合 `^[A-Za-z][A-Za-z0-9_]{0,63}$` 的字符串；enum 草稿初始带一个示例或两个空选项？注意 `validateFieldDefinitionDraft` 对空 value/label 不计入 `formIssues` 但计入 `issues`（会禁用保存按钮），所以新建 enum 草稿应预填两个合法默认选项（如 `optionA`/`选项 A`、`optionB`/`选项 B`）或至少 1 个合法选项，让用户可直接改标签保存。
  - 类型绑定卡片 `data-testid="type-bindings-card"`：类型 select `aria-label="绑定任务类型"`（6 个预设类型），每个 active 字段复选框 `aria-label="启用 {field.label}"` 和 `aria-label="必填 {field.label}"`，保存按钮 `保存类型绑定`。

- [x] Step 1: 写失败组件测试（mock `fetcher` 返回字段列表与绑定，断言列表渲染、点击 `单选` 快捷卡片后编辑器出现 enum 且 cardinality single、修改名称并点击 `data-save-field-definition` 按钮触发 `POST /api/v1/fields`、保存成功后重新拉取列表；编辑已有字段时出现 `[data-type-locked]` 且保存走 `PATCH /api/v1/fields/{id}`；类型绑定勾选后保存调用 `PUT /api/v1/task-types/Bug/fields`）。
- [x] Step 2: 跑 `pnpm vitest run packages/task-app/tests/field-settings.test.tsx` 确认 RED。
- [x] Step 3: 实现 `TaskFieldsSettings.tsx`，注册到 `module/client.ts`，更新 `settings.page.yaml`。
- [x] Step 4: 确认测试 GREEN（注意 `FieldDefinitionEditor` 的 `useEffect` 异步加载选项 / 保存后异步刷新用 `await screen.findBy...` / `waitFor` 断言）。

### Task 4: `TaskBoardView` 新建任务表单与详情自定义属性编辑

**Files:**
- Modify: `packages/task-app/src/frontend/components/TaskBoardView.tsx`
- Test: `packages/task-app/tests/task-board-custom-fields.test.tsx`（`// @vitest-environment jsdom`）

**Interfaces & 选择器约定:**
- 工具栏 `新建任务` 按钮（`data-testid="open-create-task"`），创建面板 `data-testid="create-task-panel"`：标题 input `aria-label="任务标题"`、类型 select `aria-label="任务类型"`、优先级 select `aria-label="任务优先级"`、自定义字段包装 `data-custom-field={fieldId}`、提交按钮 `创建任务`。
- 详情自定义区 `data-testid="detail-custom-fields"`：每个字段包装 `data-custom-field={fieldId}`，保存按钮 `保存自定义属性`（`data-testid="save-custom-fields"`）。
- 内部状态：`rawById: Record<string, Record<string, unknown>>` 存原始任务行；`allFields`（`GET /api/v1/fields`）、`memberOptions`（`GET /api/v1/members` → `{ value: id, label: name }`）、`bindingsByType: Record<string, TypeBindingItem[]>`（需要某 typeId 时拉 `GET /api/v1/task-types/${encodeURIComponent(typeId)}/fields` 并缓存）。
- 详情适用字段：`fieldsForTaskType(selected.typeId ?? 'Task', allFields, bindingsByType[typeId])` 与 `allFields` 中已在 `rawById[selected.id]` 有非空自定义值的字段合并去重。`customDraft` 在选中任务或字典/绑定加载后同步（仅在未脏时重置，避免输入中被覆盖）；保存时只发送 `dirtyKeys` 对应的 `data`（`undefined` 转 `null`），PATCH 成功后更新 `tasks`/`rawById`/`versionsRef` 与本地草稿。

- [x] Step 1: 写失败测试：
  - mock fetcher 或全局 fetch（组件若用全局 fetch，测试中 `vi.stubGlobal('fetch', mockFn)`，`afterEach` `vi.unstubAllGlobals()`）：看板查询 `/api/tasks/query` 返回 1 条 `typeId: 'Bug'` 含 `fld_env: 'prod'` 的任务；`/api/v1/fields` 返回 `fld_env`（enum prod/staging）与 `fld_extra`（text）与 `fld_task_only`（text）；`/api/v1/task-types/Bug/fields` 返回仅绑定 `fld_env`（required true）与 `fld_extra`。
  - 断言打开新建面板选 `Bug` 类型后不显示 `fld_task_only`、显示 `fld_env`；填写标题并提交断言 POST `/api/v1/tasks` body 的 `data` 不含未触碰的 `fld_extra`（或符合 `buildCreateCustomData`），创建成功后调用 reload。
  - 详情选中卡片或直接断言详情区渲染 `fld_env` 自定义编辑项，修改后点保存触发 `PATCH /api/v1/tasks/{id}` 带 `expectedVersion` 与 `patch.data`。
- [x] Step 2: 确认 RED（组件当前无这些元素/行为）。
- [x] Step 3: 扩展 `TaskBoardView.tsx` 实现上述逻辑（保持现有 Kanban、DataGrid、`ProgressBreakdownCard` 和拖拽行为不变）。
- [x] Step 4: 确认新测试与 `task-app` 全部测试 GREEN。

### Task 5: 模块构建、web-shell 装配与端到端验证

- [x] Step 1: 运行根 `pnpm test`、`pnpm typecheck`、`cd packages/task-app && pnpm exec tsc --noEmit -p tsconfig.json && pnpm build:module`。
- [x] Step 2: 运行 `cd apps/web-shell && pnpm assemble:modules && pnpm validate:modules`（或 `pnpm build` 一起验证）与 `pnpm exec tsc --noEmit`。
- [x] Step 3: 用隔离 `TASK_DB_PATH` 启动 `web-shell` 做 HTTP + 页面冒烟（登录后 `/tasks/settings` 与 `/tasks/board` 200，`/api/v1/members` 带 cookie 200；检查页面 chunk 中挂载 `TaskFieldsSettings` 与 `TaskBoardView` 无报错），如本机有 playwright 可用则做浏览器级点击验证，否则如实汇报未做浏览器点击验证。清理临时服务与临时文件。
- [x] Step 4: 更新计划复选框并汇报。
