# 任务父子关系与依赖/关联设计

**Goal:** 按文档 4.2（`Task.parentId`、`Relation`）落地父子/子任务（不成环、同空间跨项目双方可见、子任务汇总与详情跳转）和依赖/相关关系（`depends_on`/`relates_to`、依赖不成环、跨项目双方可见、不可见任务不泄露），并在任务详情提供 Pactor UI 面板。

## 1. 数据模型（Migration v10）

- `task` 表通过 `addColumnIfMissing` 增补 `parent_id TEXT` 列（默认 NULL）并建索引 `idx_task_parent(parent_id)`。`TaskTableRow` 增加 `parent_id: string | null`；`toApiRow` 增加输出 `parentId: row.parent_id ?? null`。
- 新表 `relation`（非父子任务关系）：`id` PK（`rel_<16hex>`）、`workspace_id`、`source_task_id`、`target_task_id`、`type`（`'depends_on' | 'relates_to'`）、`version`（默认 1）、`created_by`、`created_at`，`UNIQUE(source_task_id, target_task_id, type)`；索引 `idx_relation_target (target_task_id, type)` 与 `idx_relation_source (source_task_id, type)`。
  - 方向语义：`depends_on` 表示 **`source_task_id`（依赖方）依赖 `target_task_id`（前置被依赖方）**，即 `target` 是 `source` 的前置任务；`relates_to` 为普通关联引用（不要求无向互斥，查询时双向返回）。

## 2. 权限与校验规则（`relation-store.ts`）

为杜绝 store 循环依赖，`relation-store.ts` **不 import `task-store` 运行时**（内部写私有函数用 SQL + `organization-store` 的 `getProjectById`/`canReadProject`/`canEditProjectTasks` 校验任务可见性、归档与权限；仅 type import `TaskTableRow`）。

- 内部可见性判定 `loadVisibleTask(db, taskId, actorId)`：task 存在、`archived_at === null`、`project.status === 'active'` 且 `canReadProject(db, project, actorId)` 才返回 `{ row, project }`，否则返回 `null`。
- 读关系/子任务：当前任务必须 `loadVisibleTask` 非空（否则 404 `TaskNotFoundError`）。返回列表时**只包含当前 actor 也可见且未归档的目标任务条目**（对不可见的关联目标直接省略，不泄露其 id/code/title 存在性）。
- **父子设置**（`setTaskParent(db, { taskId, actorId, parentId, expectedVersion })`）：
  - 当前任务 `loadVisibleTask` 非空（404）且 `canEditProjectTasks`（403，project viewer 不能改父子）。
  - `task.version !== expectedVersion` → `VersionConflictError`（409）。
  - `parentId === null`：清除父任务（允许，直接解绑父引用）。
  - `parentId` 非空：不能等于自身 `taskId`（否则 `ValidationError('parent_self_reference')` 400）；目标父任务 `loadVisibleTask` 非空（当前 actor 对父任务不可见 → 404 `TaskNotFoundError` 不泄露）；父任务 `workspace_id` 必须等于当前任务 `workspace_id`（跨空间父子抛 `ValidationError('cross_workspace_relation_not_allowed')` 400，同空间跨项目双方可见则允许）。
  - **不成环**：从候选父任务沿 `parent_id` 向上追溯（带 visited 集合防御历史脏数据死循环），若链上出现当前 `taskId` → 抛 `GuardRejectedError('parent_cycle_detected')` 422。如 A.parent=null，B.parent=A，C.parent=B 后设 A.parent=C 会形成环被拒。
  - 更新 `task.parent_id` 与 `version+1`、`updated_at`（`WHERE id=? AND version=?` 乐观锁兜底），写 activity（`task.updated`，payload `{ before: { parentId: old }, after: { parentId: next } }`）与 `audit_event`/`outbox`（`task.parent_changed`）。返回最新任务行。
- **添加关系**（`addTaskRelation(db, { taskId, actorId, targetTaskId, type? })`）：
  - 当前任务（作为 `source_task_id`）`loadVisibleTask` 非空（404）且 `canEditProjectTasks`（403）。
  - `type` 缺省 `'depends_on'`，仅允许 `'depends_on'|'relates_to'`（非法 400 `invalid_relation_type`）。
  - `targetTaskId` 必须为非空字符串；等于 `taskId` 自身 → `ValidationError('relation_self_reference')` 400；目标 `loadVisibleTask` 为 null（不存在/已归档/对 actor 不可见）→ 404 `TaskNotFoundError`（满足“跨项目需双方可见”且不泄露私有任务存在性）；目标 `workspace_id` 与当前不同 → 400 `cross_workspace_relation_not_allowed`。
  - **`depends_on` 不成环**：有向边定义为 `source --depends_on--> target`（source 依赖 target）。若新增边 `taskId -> targetTaskId` 后存在从 `targetTaskId` 沿 `depends_on` 边可到达 `taskId` 的路径则成环——用 BFS 从 `targetTaskId` 沿已有 `source_task_id -> target_task_id`（`type='depends_on'`）边遍历，若可达 `taskId` 抛 `GuardRejectedError('dependency_cycle_detected')` 422。（只在本 workspace 的 relation 行内遍历，跨空间不可能成环。）
  - 幂等：相同 `(source, target, type)` 已存在时不重复插入（查询原行返回 `created: false`，写不写审计均可——返回原关系即可）；否则插入新行（version 1）写 audit/outbox `relation.created`。返回 `{ relation: RelationRecord, created }`。
- **删除关系**（`deleteTaskRelation(db, { taskId, relationId, actorId, expectedVersion })`）：
  - relation 存在且 `relation.source_task_id === taskId`（限定从该任务的 outgoing 关系删除，URL 与资源归属一致，否则 404 `RelationNotFoundError`）；当前 actor 需对 source 任务有 `canEditProjectTasks`（不可见/无编辑权返回 404 或 403：先 `loadVisibleTask(source)` 404 再 `canEditProjectTasks` 403，或 `created_by === actorId` 也允许删除自己创建的——规则定为 `canEditProjectTasks` 即可）。
  - `relation.version !== expectedVersion` → 409。删除行写 audit/outbox `relation.deleted`。返回 void。
- **查询关系与聚合投影**：
  - `getTaskRelationsView(db, { taskId, actorId })` 返回 `{ dependencies: [...], dependents: [...], related: [...], unmetDependencyCount: number, dependencyBlocked: boolean }`（其中 dependencies 为 outgoing `depends_on`，dependents 为 incoming `depends_on`，related 为双向 `relates_to` 去重后的对方任务）。每项条目结构 `{ relationId, relationVersion, type, taskId, code, title, statusCategory, statusId, version }`（只含可见目标任务）。`unmetDependencyCount` = `dependencies`（基于所有关系边计算还是仅可见边？**权限口径**：用户可见范围汇总计算——但“是否有未完成前置”若仅按可见前置算可能误导用户以为全部完成。折中：`unmetDependencyCount` 按可见前置任务中非 `done`（且非 `canceled`？前置完成条件按 `status_category === 'done'` 计算，取消的前置不算完成）统计，同时在接口返回 `hasHiddenDependencies: boolean` 标识存在当前用户不可见的前置依赖，UI 若 true 显示提示“含不可见前置依赖”！透明且不泄露私有细节）。
  - `listTaskChildren(db, { taskId, actorId })` 返回 `{ items: [...子任务 JSON（带 code/title/statusCategory/priority/assigneeId/version/parentId）], summary: { totalCount, doneCount, completionRate } }`（`totalCount` 为当前 actor 可见未归档直接子任务数，`doneCount` 其中 `status_category === 'done'` 数量，`completionRate` 为 `totalCount ? doneCount/totalCount : null`）。

## 3. REST 路由（根与 web-shell 双挂载）

- `PUT /api/v1/tasks/[id]/parent` body `{ parentId: string | null, expectedVersion: number }` → 200 `{ task: <任务 JSON 含 parentId> }`。
- `GET /api/v1/tasks/[id]/children` → 200 `{ items, summary }`。
- `GET /api/v1/tasks/[id]/relations` → 200 `getTaskRelationsView` 对象。
- `POST /api/v1/tasks/[id]/relations` body `{ targetTaskId, type? }` → 201（首次）或 200（幂等已存在）`{ relation, created }`（handler 用 `created ? 201 : 200` 状态码）。
- `DELETE /api/v1/tasks/[id]/relations/[relationId]` body/query `expectedVersion` → 200 `{ ok: true, id }`。
- `toApiRow` 同步加 `parentId`。

新增 `RelationNotFoundError` 映射 404。

## 4. UI（Pactor 组件）接入详情

新组件 `packages/task-app/src/frontend/components/TaskRelationsPanel.tsx`，props `{ taskId: string; fetcher?: FieldsFetcher; onTaskChanged?: () => void; onSelectTask?: (taskId: string) => void }`，挂载在 `TaskBoardView` 详情区（标签编辑器之后、`TaskReviewPanel` 之前），`key={selected.id}`。
- 数据加载（`loadAll`）：并行拉 `GET /api/v1/tasks/{taskId}`（获取最新 `parentId`/`version`）、`GET .../children`、`GET .../relations`，以及 `GET /api/v1/tasks?limit=100` 作为候选父任务/候选关联任务列表（排除自身）。错误捕获进面板 `error` 状态（不抛未处理 Promise）。
- 全部功能控件用 Pactor `Card/Button/Input/Segmented/Badge/Tag`：
  - **父任务与面包屑**：显示当前父任务标题（从候选任务列表或额外 `GET /api/v1/tasks/{parentId}` 查到则显示，查不到显示 parentId 文本；存在 `parentId` 时 `Button`「清除父任务」）。「设置父任务」提供 `Input ariaLabel="搜索父任务"` 过滤候选列表（排除自身），展示最多 6 个候选 `Button`（文本 `code · title`，外层 `<div data-candidate-parent={id}>`），点击候选即调 `PUT .../parent` `{ parentId, expectedVersion: 最新 taskInfo.version }`，成功后 reload 本面板并调 `onTaskChanged`，提示「父任务已更新」。跨项目父任务若不在候选前 100 也可直接输入 ID 用「按ID设置父任务」按钮（可选兜底，加简单 `Button` 用搜索框精确 ID 若有精确匹配或输入原值 — 简单只从候选按钮选择即可满足正常使用，另支持输入精确 ID 匹配任务列表）。为直观测试与使用，候选列表不过滤太多：显示前 6 个（按标题搜索过滤）。
  - **子任务**：显示汇总 `完成 done/total` 与子任务列表 `<div data-child-task={id}>`，每项 Pactor `Button` 文本为 `code · title`（点击调 `onSelectTask(id)` 切换详情）+ 状态类别 `Badge`。无子任务显示提示文本。
  - **依赖关系**：
    - 若有未完成前置（`unmetDependencyCount > 0`）显示 `Badge`「前置未完成 N 项」，`hasHiddenDependencies` 时显示提示文本。
    - 「前置依赖」列表 `<div data-relation-item={relationId}>`：显示目标任务 `title`（code）、状态 `Badge`、关系类型标签；「前置依赖」和「被依赖」和「相关」分区标题清晰。前置依赖与相关项提供 `Button`「移除」（DELETE 带 `relationVersion`）——被依赖项只展示（移除入口在源任务侧）。`Button` 在 `<div data-relation-id={relationId}>` 内供测试定位。
    - 添加关系：`Segmented` 选择类型（选项 label「前置依赖」value `depends_on`、label「关联引用」value `relates_to`），候选目标任务列表（排除自身，最多前 6 个）每项 `Button`（文本 `添加 {title}` 或 `{code} · {title}`，外层 `<div data-add-relation-candidate={id}>`）点击即 POST `/relations` `{ targetTaskId: id, type: selectedType }` → 成功后 reload + `onTaskChanged` 提示「关系已添加」；若返回 422 `dependency_cycle_detected` 等错误在唯一 `role="alert"` 展示后端 `reason`。
- 集成 `TaskBoardView`：传 `onTaskChanged={() => void reload()}`、`onSelectTask={(id) => setSelectedId(id)}`（`key={selected.id}` 保证切换子任务后面板重新初始化）。

## 5. 测试与验证
- Migration v10 测试（版本 `[1..10]`、count 10、`task.parent_id` 列存在、`relation` 表唯一约束）。
- `relation-store` 测试（权限、自指/自依赖、不成环、跨项目双方可见允许/目标不可见 404/跨空间拒绝、幂等关系、删除关系版本与权限、汇总与可见性过滤、unmetDependencyCount 与 hasHiddenDependencies）。
- 路由测试（双端 CRUD、parentId 输出、错误码、客户端不可越权、web-shell 401）。
- UI jsdom 测试（设/清父任务、子任务列表与点击切换回调、添加依赖与循环报错提示、移除关系、添加 relates_to）。
- 全量测试/typecheck/构建/备份迁移 v10/Chrome E2E（详情设父任务与子任务跳转、添加依赖看到未完成前置提示、尝试成环依赖显示 `dependency_cycle_detected`、完成前置任务后计数变化、跨项目双方可见验证）。截图目检并清理。
