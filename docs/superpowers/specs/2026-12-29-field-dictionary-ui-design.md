# 字段字典 UI 与任务自定义字段交互设计

**Goal:** 把字段字典管理能力接入现有设置页（`/tasks/settings`），并在任务看板（`/tasks/board`）提供按字段字典/类型绑定渲染的新建任务表单与详情自定义属性编辑闭环。

## 方案选择

采用**在 `task-app` 模块内新增两个 React 组件并挂进现有 YAML 页面**的方案（推荐）：
- 设置页复用 `pactor-app-task-app:settings`（`settings.page.yaml`），在顶部挂载 `TaskFieldsSettings`，保留原有 `StatusSchemeDesigner` 与 `FieldAccessMatrix` 预览块不动。无需改 sitemap 或菜单。
- 看板页 `TaskBoardView.tsx` 已是一个完整 React 客户端组件，直接在其中加新建任务面板与详情自定义属性编辑区，复用 `@pactor-app/blocks` 的 `MetaFieldInput` 与 `FieldDefinitionEditor`，与后端 `MetaFieldOption.active` 停用置灰语义完全一致。
- 替代方案（纯 YAML dataSources + Form 组件拼装）对选项编辑器、动态类型绑定与局部状态管理支持成本高，不采用。

## 组件与数据流

### 后端小补充：`GET /api/v1/members`
- `organization-store.ts` 新增 `listWorkspaceMembers(db, workspaceId)`：返回工作空间内 active principal 的 `{ id, name, kind, role }`。
- 新建 `src/modules/server/member-handlers.ts` 的 `createMemberHandlers({ db, actor })`（`handleListMembers` 带 principal active + workspace membership 校验），挂载到根和 web-shell 的 `GET /api/v1/members`。供 `user` 类型自定义字段的候选选项使用。

### 纯映射工具 `packages/task-app/src/frontend/field-dictionary-utils.ts`
- `fieldApiToView(field)`: 转为 `FieldDefinitionView`（`fieldId, label, valueType, cardinality, options: { value, label, colorToken, active }, unit/precision/emptyLabel` 从 `settings` 提取）。
- `fieldApiToDraft(field)`: 转为 `FieldDefinitionDraft`（5 个 capabilities 布尔键规范化；options 为 `EditableOption[]`）。
- `draftToFieldPayload(draft)`: 转为后端 `POST/PATCH` body（`name, description, valueType, cardinality, capabilities, options: { value, label, colorToken, active, order: (i+1)*10 }`；不传表达式型 `defaultValueExpr`/`requiredWhen`）。
- `fieldsForTaskType(typeId, fields, bindings)`: 若该类型有 `bindings`（数组非空），按绑定顺序返回其中仍 active 的字段并附 `required`；否则返回全部 active 字段（`required: false`）。返回项 `{ field, required }`。
- `buildCreateCustomData(values)`: 去掉 `undefined` 与空字符串 `''` 的键（保留 `false` 与非空数组），保证后端 `defaultValue` 能生效；空值 `null` 仅在显式清除的更新 payload 中传递。

### 设置组件 `TaskFieldsSettings`
- 数据：`GET /api/v1/fields?includeArchived=true` 加载字段；`GET /api/v1/task-types/{typeId}/fields` 加载类型绑定；保存后刷新。
- 属性列表：展示名称、key/fieldId、类型/单多值、状态；操作：编辑、归档/恢复（`PATCH` `lifecycle`）。
- 快捷类型卡片（对应文档 4.3.2 六类）：单选、多选、文本、数字、日期、人员 —— 点击生成新草稿进入编辑器。也提供“新增自定义属性”通用按钮（默认文本）。
- 编辑器：`FieldDefinitionEditor`（`lockValueType` 编辑已有字段时为 true，`lockedValues` 为已有选项 value 集合，`onChange` 更新本地 draft，`onSave` 调后端创建或更新；失败抛出带后端 `reason` 的 Error，由编辑器 `role="alert"` 展示；成功后刷新列表并选中新/已保存字段）。
  - 新建字段 `fieldId` 自动生成 `fld_<12位hex>`；`key` 可留空则默认等于 `fieldId`（设置组件提供一个语义 key 的可选文本输入）。
- 类型字段绑定区：类型下拉（`Task/Feature/Bug/Test/Review/Request`），列出 active 字段的“启用”和“必填”勾选（必填勾选仅在启用时可选/有效），“保存类型绑定”按钮 `PUT /api/v1/task-types/{typeId}/fields` 全量提交 `{ bindings: [{ fieldId, required, sortOrder }] }`。

### 看板组件 `TaskBoardView` 扩展
- 保留 `rawById`（原始任务 JSON 行）状态，避免 `rowToTaskViewModel` 丢失顶层自定义字段。
- 顶部工具栏新增“新建任务”按钮，展开创建面板：
  - 核心字段：标题（原生 input）、类型（原生 select，6 种预设类型）、优先级（原生 select，`none/low/normal/high/urgent`）。
  - 自定义属性：按选中 `typeId` 的绑定（缓存各类型绑定响应）经 `fieldsForTaskType` 计算可见字段，用 `MetaFieldInput` 渲染（label 后带 `*` 表示必填）；`user` 字段选项来自 `/api/v1/members`。
  - 提交 `POST /api/v1/tasks` `{ title, typeId, priority, data: buildCreateCustomData(values) }`；201 后清空表单、重载列表并选中新任务；失败在 `role="alert"` 中展示服务端 `reason`。
- 详情面板：保留现有只读核心属性 `TaskDetailShell`，下方新增“自定义属性”编辑区：
  - 按选中任务 `typeId` 适用字段 ∪ 任务已有自定义键（对应字段仍在字典中）渲染可编辑 `MetaFieldInput`。
  - 本地 `customDraft` 与 `dirtyKeys` 状态；点“保存自定义属性”时 `PATCH /api/v1/tasks/{id}` 携带 `{ expectedVersion: selected.version, patch: { data: dirtyPayload } }`（清除值传 `null`）。
  - 200 更新本地行与版本号、提示“自定义属性已保存”；409 重载任务并提示版本冲突；400/403 展示服务端 `reason`。

## 测试策略

- Vitest node 测试：`organization-store` 成员列表与 `/api/v1/members` 路由（根无 cookie 默认 actor / web-shell 登录 cookie 校验）。
- Vitest node 测试：`field-dictionary-utils` 纯映射与 payload 构造。
- Vitest jsdom + `@testing-library/react` 组件测试：`TaskFieldsSettings`（列表加载、快捷类型卡片、编辑器保存新建/更新调用正确 URL 与 body、valueType 锁定展示、类型绑定保存 PUT、归档切换）和 `TaskBoardView`（新建面板按类型过滤自定义字段、提交创建调用 `POST /api/v1/tasks` 且 data 不含未填默认值覆盖项、详情自定义属性修改并 PATCH 携带正确 expectedVersion）。
- 收尾：`pnpm test`、根/`task-app`/`web-shell` 类型检查、`task-app` `build:module`、`web-shell` `assemble:modules` + `validate:modules` + `next build`，隔离库启动 `web-shell` 做 HTTP 与页面冒烟（若环境有可用的无头浏览器则补页面交互冒烟）。
