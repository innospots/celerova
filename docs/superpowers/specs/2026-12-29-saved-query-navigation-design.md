# 保存筛选（SavedQuery）与固定导航（NavigationEntry）设计

**Goal:** 按文档 5.3.1–5.3.3 落地过滤标签（保存的查询，非任务标签）与固定导航入口（保存查询/字段维度/里程碑三类），实现团队共享、服务端 `currentUser` 解析、字段/枚举失效检测与禁止静默忽略、权限内维度值计数与点击值等价筛选，并在看板左侧挂载 Pactor UI 导航面板。

## 1. 数据模型（Migration v8）

- `saved_query`：`id` PK（`sq_<16hex>`）、`workspace_id`、`name`、`icon`（可空）、`owner_id`、`share`（`'personal'|'team'`，默认 `'personal'`）、`project_ids_json`（默认 `'[]'`，空数组表示不限定特定项目）、`filter_json`（可空 FilterAstNode JSON）、`sort_json`（默认 `'[]'`）、`group_by_json`（默认 `'[]'`）、`default_view`（`'board'|'list'|'table'`，默认 `'board'`）、`layout_json`（默认 `'{}'`）、`version`（默认 1）、`created_at`、`updated_at`，`UNIQUE(workspace_id, owner_id, name)`（同一创建者名下不重名）。
- `navigation_entry`：`id` PK（`nav_<16hex>`）、`workspace_id`、`owner_id`、`kind`（`'savedQuery'|'dimension'|'milestone'`）、`ref_id`（`NOT NULL DEFAULT ''`）、`field_id`（`NOT NULL DEFAULT ''`）、`title`、`sort_order`（默认按 max+10）、`default_view`（默认 `'board'`）、`version`（默认 1）、`created_at`、`updated_at`，`UNIQUE(workspace_id, owner_id, kind, ref_id, field_id)` 保证幂等固定。

## 2. SavedQuery 规则（`saved-query-store.ts`）

- **可见性**：`owner_id === actorId` 的个人查询本人可见；`share === 'team'` 的同 workspace 活跃成员均可见可用。他人 personal 查询读取/执行/修改/删除一律 404 `SavedQueryNotFoundError`（不泄露存在性）。列表 `listSavedQueries` 只返回本人全部查询 + 工作空间内 team 共享查询（支持 `scope: 'all'|'mine'|'team'` 过滤参数，默认 `'all'`）。
- **修改与删除**：只有 `owner_id === actorId` 本人可 PATCH / DELETE（即使 team 共享其他成员也只可执行/查看/自行保存自己的，返回 403 `PermissionDeniedError`）。必须 `expectedVersion` 匹配（409）。删除为物理删除查询定义行（`navigation_entry` 不级联删他人固定项——他人固定项解析时标记 `broken: true`；同步删除本人指向该查询的固定项）。
- **创建/更新输入校验**：`name` trim 非空 ≤ 80；`share` ∈ `personal|team`；`defaultView` ∈ `board|list|table`；`projectIds` 为字符串数组；`sort` 为数组；`groupBy` 为字符串数组；`filter` 若为 AST 先做标签条件剥离（`extractLabelFilter`）与 `'labelIds'` groupBy 剥离后调用 `compileQuerySpec` 做结构/字段/运算符校验（失败转 400 `ValidationError` 或 `QueryPolicyError` → 403 `query_policy`；save 时用户主动保存非法 filter 直接报错不保存）。写 audit_event/outbox `saved_query.created` / `updated` / `deleted`。
- **健康度 `evaluateSavedQueryHealth(db, record)`** 返回 `{ valid: boolean, issues: string[] }`（只读检查，不修改定义）：
  - 对每个 `filter` cond（递归遍历 group children，防御性跳过非对象节点并记 issue `malformed-ast`）：字段必须在有效 policies（`POC_QUERY_FIELDS` + `buildCustomQueryFieldPolicies`，归档自定义字段自动不在其中）中存在、允许 `'filter'` context、包含该 `op`；`fieldId === 'labelIds'` 额外检查运算符白名单及引用的标签 ID 存在且未归档（引用归档标签记 `archived-label:<id>`）。
  - 自定义枚举字段（查 `field_def.value_type === 'enum'` 且当前 active）的 `eq/ne`（value 字符串）或 `in/notIn`（数组值）引用值必须在 `field_option` 且 `active = 1`（停用或删除的选项值记 `inactive-option:<fieldId>:<value>`——这就是“保存后枚举被停用导致配置失效”的场景）。
  - `sort` 每项字段存在且允许 `'sort'`；`groupBy` 每项允许 `'group'`（或 `'labelIds'`）。
  - `projectIds` 每项对应 project 存在且 `status === 'active'`（否则记 `project-inactive:<id>`）。
  - `issues` 非空则 `valid: false`。
- **执行 `POST .../execute`（`handleExecuteSavedQuery(id, body)`）**：
  - 先校验查询可见（他人 personal 404）。
  - 若 `health.valid === false` → 返回 422 `{ error: 'guard_rejected', reason: 'saved_query_invalid', issues: health.issues }`（**绝不静默忽略失效条件执行**）。
  - 组装有效 `QuerySpec`：`filter` = saved filter 与 `projectIds` 范围条件（非空时 `{ kind: 'cond', fieldId: 'projectId', op: 'in', value: projectIds }`）通过 `and` 组合（只收窄不放宽）；`sort` = saved sort；`groupBy` = saved groupBy；`limit/offset/groupKey` 从 body overrides 读取（非必填，校验有限数字）。
  - 用**当前请求 actorId** 构建任务 handler 调 `handleQuery(effectiveSpec)`（`createTaskHandlers` 传当前 actorId/workspaceId，编译器把 `currentUser` 解析为当前请求人；`buildVisibleProjectScope` 按当前人的可见项目过滤——team 共享者没有某项目权限时看不到该项目任务）。

## 3. NavigationEntry 规则与维度值（`navigation-store.ts` / `navigation-handlers.ts`）

- 固定入口仅操作本人（`owner_id = actorId`）：PATCH/DELETE 非本人入口返回 404 `NavigationEntryNotFoundError`。修改需 `expectedVersion` 匹配（409）；支持 `title`、`sortOrder`、`defaultView` 更新。删除即取消固定。
- `POST /api/v1/navigation`（固定入口）body `{ kind, refId?, fieldId?, title?, defaultView? }`：
  - `savedQuery`：`refId` 必须是当前用户可见的 savedQuery（本人或同空间 team），否则 404/400；默认 `title` 取查询名称，`field_id = ''`。
  - `milestone`：`refId` 里程碑存在且项目 active 且当前用户 `canReadProject`，否则 404；默认 `title` 取里程碑名称，`field_id = ''`。
  - `dimension`：`fieldId` 必须存在于当前有效查询策略且含 `'filter'` context（如 `priority`、`statusCategory`、`assignee`、`ownerId`、自定义字段或特殊 `'labelIds'` 标签维度），默认 `title` 取人类可读名称（`priority` → `优先级`、`statusCategory` → `状态类别`、`assignee` → `负责人`、`ownerId` → `任务负责人`、`labelIds` → `任务标签`，自定义字段取 `field_def.label`）。`ref_id = ''`。
  - 插入用 `ON CONFLICT(workspace_id, owner_id, kind, ref_id, field_id) DO UPDATE` 更新 title/defaultView（重复固定幂等不重复建行），`sort_order` 新建取当前用户 max+10。返回 `{ entry }`。写 audit/outbox `navigation.pinned` / `navigation.updated` / `navigation.unpinned`。
- `GET /api/v1/navigation` 返回 `{ entries: [...] }`，按 `sort_order ASC, created_at ASC` 排序并解析目标：
  - 每条含 `{ id, kind, refId, fieldId, title, sortOrder, defaultView, version, broken, resolvedLabel, health? }`。
  - `broken` 计算：目标 savedQuery 已删除或对当前用户不可见（他人取消共享转个人了）→ `true`（`resolvedLabel: '已失效的过滤标签'`）；milestone 已删除/归档/项目不可见 → `true`；dimension 字段已从策略移除（如字段被归档）→ `true`。`resolvedLabel` 优先给最新名称（savedQuery 用最新 name，milestone 用最新 title，dimension 用当前 label；`title` 为用户自定义覆盖或初始名）。
- 维度值接口 `GET /api/v1/navigation/dimension-values?fieldId=<id>`：
  - 校验 `fieldId` 可分组（有效 policy `contexts` 含 `'group'`，或为 `'labelIds'`），否则 400 `dimension_not_groupable`。
  - 直接复用当前 actor 的 task handler `handleQuery({ groupBy: [fieldId] })` 计算分组计数（天然复用项目权限 scope、状态/标签分组逻辑与去重口径）→ 返回 `{ fieldId, groups }`（每项 `{ key, value, label, count }`）。
  - 前端点击值节点的过滤条件映射纯函数 `dimensionGroupToFilter(fieldId, group)`：`group.key === '__empty__'` 或 `group.value === null` → `{ kind: 'cond', fieldId, op: 'empty' }`（`labelIds` 同理支持 `empty`）；否则 `{ kind: 'cond', fieldId, op: 'eq', value: group.value }`。放后端 `src/modules/server/navigation-handlers.ts` 导出纯函数或前端 utils？放前端 `packages/task-app/src/frontend/saved-query-utils.ts`（纯函数，前端单测直接测；服务端只提供 groups 数据）。

## 4. REST 路由汇总（根 + web-shell 双挂载）

- `GET / POST /api/v1/saved-queries`
- `GET / PATCH / DELETE /api/v1/saved-queries/[id]`
- `POST /api/v1/saved-queries/[id]/execute`
- `GET / POST /api/v1/navigation`（GET 列表解析，POST 固定）
- `PATCH / DELETE /api/v1/navigation/[id]`
- `GET /api/v1/navigation/dimension-values?fieldId=...`（静态段 `dimension-values` 优先于 `[id]`，Next App Router 自动处理）

新增错误 `SavedQueryNotFoundError`、`NavigationEntryNotFoundError` 映射 404。

## 5. UI（Pactor 组件）与看板集成

- 纯映射工具 `packages/task-app/src/frontend/saved-query-utils.ts`（node 单测）：
  - `dimensionGroupToFilter(fieldId: string, group: { key: string; value: unknown }): FilterAstNode`
  - `mergeFilterWithExtra(base?: FilterAstNode, extra?: FilterAstNode): FilterAstNode | undefined`（都有用 and 组合，只有一个直接用）
  - `savedQuerySummaryLabel(q)` 或格式化辅助。
- 组件 `SavedQueryNavPanel`（`packages/task-app/src/frontend/components/SavedQueryNavPanel.tsx`，全 Pactor `Card/Button/Input/Segmented/Checkbox/Badge/Tag/Empty`）：
  - 顶部「保存当前筛选」`Button` 切换内联表单：名称 `Input ariaLabel="过滤标签名称"`、共享 `Segmented`（个人/团队共享）、`Checkbox` `保存后固定到导航`（默认勾选）+ `Button`「保存过滤标签」。保存成功刷新过滤标签列表与固定导航，提示「过滤标签已保存」。
  - 「固定导航」列表（外层 `data-testid="pinned-nav-list"`）：每项 `<div data-nav-entry={id}>`：
    - `savedQuery`：显示标题按钮点击应用查询（拉详情检查 `health`，有效 `onApplySpec` 应用其 filter/sort/groupBy；失效或 `broken` 展示面板内错误提示不应用）；`Button`「取消固定」。
    - `dimension`：显示标题按钮切换展开值节点（调 dimension-values 接口，值按钮显示 `label (count)`，点击 `onApplySpec({ filter: dimensionGroupToFilter(...) })`）；`Button`「取消固定」。失效 `broken` 项显示 `配置失效` Badge 不可点击应用。
    - `milestone`：显示标题按钮点击 `onOpenMilestone?.()`（默认跳 `/milestones`）；`Button`「取消固定」。
  - 快速固定维度行：4 个 Pactor `Button`「固定优先级」「固定状态」「固定负责人」「固定标签」一键 POST dimension 固定（重复固定幂等）。
  - 「过滤标签库」列表（外层 `data-testid="saved-query-list"`）：本人 personal + team 共享项，每项 `data-sq-id={id}` 显示名称、`Badge`（团队/个人）、`health.valid` false 时 `Badge`「配置失效」并列出首条 issue；点击名称应用（同 health 拦截）；`Button`「固定」（未固定时）；仅当 `q.ownerId === currentActorId`（后端返回 `canEdit: true` 字段避免前端猜身份——后端 `serializeSavedQuery` 计算 `canEdit: record.ownerId === actorId` 一并返回！）显示 `Button`「删除」（DELETE 带 `expectedVersion`）。后端 `serializeSavedQuery` 加 `canEdit` 和 `ownerId` 字段。
  - 错误统一显示在面板内一个 `<div role="alert">`。
- 看板 `TaskBoardView` 集成：
  - 新增 state `appliedSavedSpec: { filter?: FilterAstNode; sort?: QuerySortItem[]; groupBy?: string[] } | null` 与 `appliedSavedName`。
  - 在 `TaskBoardView` 主内容外包一层两栏 grid（左 `260px` 栏放 `<SavedQueryNavPanel>`，右放原有全部看板内容 div，外层保留 `data-testid="task-board-view"` 容器在最外层 div 上 —— 现有测试找 `task-board-view` 和卡片 button 都不受影响）。
  - `extraFilter` 计算合并 savedQuery 按钮过滤、标签筛选过滤和 `appliedSavedSpec?.filter`（全部 AND 合并——保存筛选内 `labelIds` 条件同样可与标签筛选叠加）；`fetchTaskSnapshot` 增加可选 `sort` 参数传给 `dataGridRequestToQuerySpec`（`activeSort = appliedSavedSpec?.sort ?? []`）。应用保存筛选时若有 `groupBy` 非空则提示已应用（看板列仍按状态展示，排序与筛选立即生效；标签/分组汇总卡不受影响）。
  - 顶部 `SAVED_QUERIES`（全部/我的/高优）按钮点击时清除 `appliedSavedSpec`（回到预设过滤模式）；应用 `appliedSavedSpec` 时顶部显示可点击清除的 `Button`「清除过滤标签」。

## 6. 测试策略
- 迁移 v8 测试（版本 `[1..8]`、count 8，两表与唯一约束）。
- `saved-query` store/路由测试：权限与 team 共享边界（A 的 personal B 列表不可见/读取执行 404；B 不可改 A 的 team 查询 403，B 可执行）、`currentUser` 按当前执行人解析（A 存 `ownerId = currentUser` 团队查询，B 执行返回 B 的任务而非 A）、`projectIds` 只收窄不扩权（B 执行带 A 私有项目 id 的共享查询看不到该项目）、字段归档与枚举停用后 `health.valid=false` 且 execute 返回 422 带 issues、label 条件合法保存与归档标签失效、标签重名 400 与版本冲突 409。
- Navigation 路由测试：三类 pin 幂等（重复 POST 不产生两条）、默认值与自定义 title 覆盖、权限校验（不能 pin 不可见私有里程碑/他人 personal 查询）、他人 PATCH/DELETE 404、维度值计数受权限约束（非项目成员维度计数不含私有项目任务）、目标删除/归档后 `broken: true`。
- 前端 utils 单测（`dimensionGroupToFilter` 普通值与空值映射、`mergeFilterWithExtra`）与 `SavedQueryNavPanel` jsdom 测试（保存当前筛选并固定、列表 health 失效拦截应用并提示、点击维度值节点回调过滤条件、取消固定与删除、快速固定维度按钮）。看板集成测试确认应用保存筛选后查询 body 带对应 filter。
- 全量测试、三包 typecheck、模块构建与两端生产构建、备份迁移 v8、Chrome E2E 全链路验证（保存当前筛选为团队过滤标签并固定 → 左侧出现固定项与维度固定 → 点击维度值过滤任务 → 停用枚举后显示配置失效且拒绝执行 → 另一用户/无权限者共享查询数据隔离 → 截图目检）。
