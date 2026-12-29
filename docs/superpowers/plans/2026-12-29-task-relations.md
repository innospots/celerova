# Task Relations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans inline. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 按 spec `docs/superpowers/specs/2026-12-29-task-relations-design.md` 实现父子 parentId、Relation 依赖/关联、防环与跨项目可见规则、REST 双端路由和详情 Pactor 关系面板。

**Constraints:**
- 严禁 git 写操作；根新路由不导出 `runtime`；web-shell 用 `getShellHandlersForRequest` + `path.relative`；TDD 先 RED 后 GREEN。
- `relation-store.ts` 不运行时 import `task-store`（防环），只用 `organization-store`/`errors` 和 type-only `TaskTableRow`。`sqlite-store.ts` 不 import `relation-store`。

### Task 1: Migration v10 与基础类型
- `migrations.ts` v10：`addColumnIfMissing(db, 'task', 'parent_id TEXT')`，建 `relation` 表（含 `version`、`UNIQUE(source_task_id, target_task_id, type)`）与两个索引。
- `sqlite-store.ts` `TaskTableRow` 加 `parent_id: string | null`；`task-handlers.ts` `toApiRow` 加 `parentId: row.parent_id ?? null`。
- `tests/migrations-and-organization.test.ts` 版本 `[1..10]`、count 10；新增 `tests/relation-migration.test.ts` → RED → GREEN。
- `errors.ts` 加 `RelationNotFoundError`，`toErrorResult` 映射 404。

### Task 2: `relation-store.ts`
- 按 spec 接口导出：`setTaskParent`、`addTaskRelation`、`deleteTaskRelation`、`getTaskRelationsView`、`listTaskChildren`（返回 camelCase `RelationRecord` `{ id, workspaceId, sourceTaskId, targetTaskId, type, version, createdBy, createdAt }`）。
- Test `tests/relation-store.test.ts` → RED → 实现 → GREEN。

### Task 3: relation-handlers、工厂与双端路由
- `src/modules/server/relation-handlers.ts`：`createRelationHandlers({ db, actor })`：`handleSetParent(taskId, body)`（`expectedVersion` 必填数字，`parentId` 为 null 或 string）、`handleListChildren(taskId)`、`handleGetRelations(taskId)`、`handleAddRelation(taskId, body)`（`status = created ? 201 : 200`）、`handleRemoveRelation(taskId, relationId, body)`（`expectedVersion` 支持 body 或 query 由路由传对象）。
- 工厂 `getRelationHandlersForActor` + shell bundle `relation`。
- 5 组路径 ×2 = 10 个路由文件：
  - `api/v1/tasks/[id]/parent/route.ts`（PUT）
  - `api/v1/tasks/[id]/children/route.ts`（GET）
  - `api/v1/tasks/[id]/relations/route.ts`（GET/POST）
  - `api/v1/tasks/[id]/relations/[relationId]/route.ts`（DELETE）
- Test `tests/relation-routes.test.ts` → RED → 实现 → GREEN（全量测试跑通）。

### Task 4: `TaskRelationsPanel` UI 与详情挂载
- Create `TaskRelationsPanel.tsx`（Pactor `Card/Button/Input/Segmented/Badge/Tag`）。props `{ taskId, fetcher?, onTaskChanged?, onSelectTask? }`。
- Modify `TaskBoardView.tsx` 挂载 `<TaskRelationsPanel key={selected.id} taskId={selected.id} fetcher={fetcher} onTaskChanged={() => void reload()} onSelectTask={(id) => setSelectedId(id)} />`（放在 `task-labels-editor` 后、`TaskReviewPanel` 前）。给既有看板测试 mock 补 `GET` 路径含 `/relations`、`/children` 的返回（`{ relations: ..., items: [] }` —— 统一 `{ items: [], summary: { totalCount: 0, doneCount: 0, completionRate: null }, dependencies: [], dependents: [], related: [], unmetDependencyCount: 0, dependencyBlocked: false }` 兼容两个接口形状，同时组件内部对缺失字段有默认空数组兜底）。
- Test `packages/task-app/tests/task-relations-panel.test.tsx` → RED → 实现 → GREEN。

### Task 5: 全量构建、备份迁移 v10 与 Chrome E2E
- 全量测试/类型检查/模块打包/两端生产构建（exit 0）；真实库备份迁移 v10 哈希验证。
- 隔离临时库 Chrome E2E：在详情设置父任务与子任务点击切换、添加前置依赖显示未完成提示、反向添加形成循环依赖显示 `dependency_cycle_detected` 报错、完成前置任务后未完成计数减少、截图目检并清理。
