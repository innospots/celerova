# 任务标签 Label 与详情执行字段编辑设计

**Goal:** 按文档 4.2（Label）、4.3.1 与 5.3.1 落地标签字典与任务多标签关联、QuerySpec 标签筛选与多值标签分组；在任务看板详情中开放优先级/负责人/执行者/截止时间编辑与标签编辑/快捷新建，并接入标签字典管理卡。UI 优先使用 Pactor（`Button/Input/Segmented/Checkbox/Badge/Tag/Card/Empty`）与 Pactor Pro（`Kanban` 原生 `labels` 标签定义渲染彩色标签）。

## 1. 数据模型（Migration v7）

- `label`：`id` PK（`lbl_<16hex>`）、`workspace_id`、`name`、`color_token`（默认 `'gray'`）、`lifecycle`（`'active'|'archived'`，默认 `'active'`）、`version`（默认 1）、`created_by`、`created_at`、`updated_at`，`UNIQUE(workspace_id, name)`（代码层再按 `LOWER(name)` 做大小写不敏感查重，冲突 400 `label_already_exists`）。
- `task_label`：`task_id`、`label_id`、`created_at`，PK `(task_id, label_id)`，索引 `idx_task_label_label(label_id, task_id)`。

## 2. 权限与业务规则（`label-store.ts`）

- 标签读取：工作空间 active 成员（handler `authError` 校验 principal active + membership）。
- 创建标签：工作空间角色 `owner/admin/member` 可快速创建（`guest` 拒绝 403 `label.create.forbidden`）；`name` trim 后非空且长度 ≤ 40；大小写不敏感重名抛 `ValidationError('label_already_exists')`。`colorToken` 允许常用色键字符串（默认 `'gray'`）。
- 编辑/归档标签（`PATCH`）：需工作空间 `owner` 或 `admin`（否则 403），需 `expectedVersion` 匹配（409）。重命名按 `LOWER(name)` 排重；`lifecycle: 'archived'` 归档后不再允许新附加到任务，但已附着的历史标签保留显示与关联（可手动移除）。
- 设置任务标签（`PUT /api/v1/tasks/[id]/labels`）：
  - 通过 `getVisibleTaskContext` 校验任务可见且未归档（否则 404 `TaskNotFoundError`）；需 `canEditProjectTasks`（项目 viewer 拒绝 403）。
  - `expectedVersion` 必填并匹配 `task.version`（409）。`labelIds` 必须为字符串数组，服务端按数组顺序去重；每个 labelId 必须在当前 workspace 存在，且 `lifecycle === 'active'`（若已附着在任务上的归档标签保留在当前集合中则允许——更稳妥直接要求全部 active：本期规则为提交的 `labelIds` 集合中每个标签必须 active，用户移除归档标签后再保存符合直觉；若详情初始草稿含已归档标签，展示但提示移除后保存——简单起见允许“未变更的原已附着归档标签”通过，与枚举停用逻辑一致：`allowed if label.active || oldSet.has(id)`，干净且用户友好）。规则定为：`active` 或属于该任务原已附着集合。
  - 同一事务替换 `task_label` 关联，`task.version` +1 与 `updated_at` 更新，写 `activity`（`kind: 'task.updated'`，`payload: { before: { labelIds: oldIds }, after: { labelIds: newIds }, actorId }`，使活动流可见标签变更）以及 `audit_event` / `outbox`（`task.labels_updated`）。
  - 标签本身不产生新权限（标签只是任务分类字段，不改项目可见性）。

## 3. 任务 API 输出与查询筛选/分组

- 任务 API JSON 统一携带 `labelIds: string[]`（`toApiRow(row, labelIds?)` 第二参数；`task-handlers` 中列表查询批量 `WHERE task_id IN (...)` 查询一次映射，详情/创建/更新单条查询，避免 N+1）。既有 `rowToTaskViewModel` 读取 `row.labelIds` 和 `taskToKanbanCard` 映射 `labels` 自动生效。
- `handleQuery`（`QuerySpec`）支持 `labelIds` 字段条件（不放进静态 SQL 列策略表，单独参数化 `EXISTS` 生成）：
  - 允许 `fieldId === 'labelIds'` 出现在顶层 `cond` 或 `and` 组合节点内；若出现在 `or` 子树下抛 `QueryPolicyError('label-filter-or-not-supported', 'labelIds')`（403 `query_policy`），避免把 OR 条件改宽。
  - 提取出的 cond 从 AST 移除并替换为恒真空组 `{ kind: 'group', op: 'and', children: [] }`（编译器输出 `1=1`），生成的参数化 SQL 与参数拼接到最终 `whereSql`/`params`（外层仍受 `buildVisibleProjectScope` 空间/项目权限约束）。
  - 支持运算符：`eq` / `contains`（单 labelId，`EXISTS ... label_id = ?`）、`ne`（`NOT EXISTS ... = ?`）、`in`（任一包含，`IN (...)`；空数组输出 `1=0`）、`notIn`（不包含，`NOT IN` 或 `NOT EXISTS`；空数组 `1=1`）、`empty`（`NOT EXISTS` 该任务任意标签）、`notEmpty`（`EXISTS`）。其他运算符抛 `QueryPolicyError('unsupported-operator', 'labelIds')`。
- 按标签分组：`spec.groupBy` 含 `'labelIds'` 时（只允许单独 `['labelIds']`，与其他分组字段混用抛 `QueryPolicyError('group_by_label_only', 'labelIds')`），在交给编译器前剥离 `groupBy` 与 `groupKey`，自行计算分组：
  - 统计所有 active 标签中在「当前权限与筛选范围内」有任务的标签分组（按标签创建顺序），SQL 用 `JOIN task_label ... WHERE t.id IN (SELECT id FROM task WHERE <whereSql>)` 子查询隔离作用域与筛选，`COUNT(DISTINCT t.id)` 计每组任务数（同一任务多标签会在多个组出现——符合文档多值分组口径）。同时计算无标签任务组（`EMPTY_GROUP_KEY` / label `'未设置'`，仅当数量 > 0 时输出）。
  - `spec.groupKey === undefined` 返回 `{ rows: [], rowCount: <唯一任务数>, totals, summary, groups, groupTotalMode: 'multi-value-occurrences' }`。
  - `spec.groupKey` 给定某段（`labelId` 或 `__empty__`）时，按该组条件过滤任务行（`id IN (SELECT task_id FROM task_label WHERE label_id = ?)` 或 `id NOT IN (SELECT task_id FROM task_label)`），返回该组分页 `rows`（带 `labelIds`）与 `rowCount`（组内任务数）及全局 `totals`/`summary`。

## 4. REST 路由（根与 web-shell 双挂载）

- `GET / POST /api/v1/labels`
  - GET query `includeArchived=true` → `{ labels: [{ id, labelId, name, label, colorToken, lifecycle, version, taskCount }] }`（`taskCount` 关联的未归档任务数，便于管理界面参考）。
  - POST `{ name, colorToken? }` → 201 `{ label }`。
- `PATCH /api/v1/labels/[id]` body `{ name?, colorToken?, lifecycle?, expectedVersion }` → `{ label }`。
- `GET / PUT /api/v1/tasks/[id]/labels`
  - GET → `{ labels: [...] }`（当前任务附着标签对象数组，按标签名/创建序，含已附着的归档标签）。
  - PUT body `{ labelIds: string[], expectedVersion: number }` → `{ task: <带 labelIds 的任务 JSON>, labels: [...] }`；同时支持命令？不必额外加 command，REST 与 PATCH task 已够（`task.labels` command 可选不加）。

## 5. UI（Pactor / Pactor Pro 组件）

- **标签字典管理卡**（`LabelDictionaryCard` 放在 `TaskFieldsSettings` 内底部，作为第四张 Pactor `Card`）：
  - 新建：标签名 `Input`（`ariaLabel="新标签名称"`）+ 颜色 `Segmented`（灰 `gray`、红 `red`、橙 `amber`、绿 `green`、蓝 `blue`、紫 `purple`）+ `Button`「新建标签」。
  - 列表行（外层 `div[data-label-row]`）：`Tag`/`Badge` 展示名称与色点/色标、关联任务数、已归档标识，`Button`「归档」/「恢复」（非管理员点击后后端 403 原因展示在 `role="alert"`）。
- **看板集成**（`TaskBoardView`）：
  - 加载 `/api/v1/labels` 得 `allLabels`；给 Pactor Pro `<Kanban labels={kanbanLabelDefs}>` 传 `{ id, name, tone }`（将 label `colorToken` 映射到 `KanbanTone`：`red→red`、`amber→amber`、`green→green`、`blue→blue`、`purple→purple`、`gray→gray` 等按 `KanbanTone` 合法值映射），卡片标签自动渲染彩色中文名。
  - 工具栏加标签筛选 `Segmented`（`全部标签` + active 标签名），选中后将 `extraFilter` 与现有 savedQuery 条件用 `{ kind: 'group', op: 'and', children: [...] }` 组合 `{ kind: 'cond', fieldId: 'labelIds', op: 'eq', value: selectedLabelId }`；同时 `dataSource` 用更新后的 `extraFilter`。
  - 「标签分组」切换按钮（Pactor `Button`「按标签汇总」切换显示一个标签分组卡）：用 `POST /api/tasks/query` `{ groupBy: ['labelIds'] }` 获取各标签分组任务数，以 Pactor `Button` 列表展示「标签名（count）」，点击某标签即应用该标签筛选（复用筛选状态）。提供「清除分组/标签筛选」按钮。
  - **详情面板**：
    - 核心字段：保留 `TaskDetailShell` 仅展示 `statusCategory`（状态迁移仍由看板拖拽/命令处理，避免重复显示 priority/dueDate 等只读项），下方新增「执行信息」编辑区：用 `MetaFieldInput` 编辑 `priority`（enum 5 档中文标签）、`ownerId`（user 成员候选）、`assigneeId`/`executorId`（user 成员候选）、`dueDate`（date）；本地 draft + dirty 跟踪 + Pactor `Button`「保存执行信息」`PATCH /api/v1/tasks/{id}` `{ expectedVersion, patch: {...dirtyFields} }`（成功 reload 并提示「执行信息已保存」，409 自动 reload 并提示版本冲突）。
    - 标签编辑区：Pactor `Checkbox` 列表（各 active 标签 label，已附着归档标签也显示并标明已归档）勾选当前选中标签集合（本地 draft）+ 快捷新建（`Input` `ariaLabel="详情新标签名称"` + `Button`「新建标签」即调 `POST /api/v1/labels` 创建成功后自动加入本地草稿并刷新 `allLabels`，也可点一次就自动保存？统一：新建标签按钮只创建字典标签并加入本地草稿勾选，用户点「保存标签」一次性 PUT 落库——行为可预期；为简化也可在创建成功后立即 PUT 附加——选立即附加：详情里点「新建并添加」创建标签成功后直接调 PUT 附加该新标签到任务并 reload，少一步且符合“快速添加”直觉）。普通勾选变更由「保存标签」按钮统一提交 PUT。

## 6. 测试与验证
- Migration v7 测试更新版本 `[1..7]`、count 7，新表与联合主键唯一约束测试。
- `label-store` 测试（权限、重名大小写不敏感、viewer 不可改任务标签、跨空间标签拒绝、归档标签历史保留、任务版本递增与 activity 记录、标签不扩权）。
- 路由与 `handleQuery` 测试（CRUD、任务标签 PUT/GET、任务 JSON `labelIds`、按 `labelIds` 过滤各运算符、OR 嵌套拒绝、按标签分组的组列表/组内分页/未设置组/权限隔离）。
- UI jsdom 测试（标签字典卡创建/归档、详情标签勾选保存与快捷新建附加、核心执行信息编辑 PATCH、看板筛选标签调用、深链等旧测试同步通过）。
- 全量测试/类型/双端构建/备份迁移 v7/Chrome 浏览器 E2E（建标签 → 详情勾选与快捷新建标签 → Kanban 卡片彩色标签名显示 → 标签筛选生效 → 核心执行字段修改保存 → 标签汇总卡）。
