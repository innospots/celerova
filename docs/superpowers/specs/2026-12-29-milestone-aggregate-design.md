# 里程碑（Milestone）独立聚合与归集设计

**Goal:** 按产品文档 4.2、4.5 落地里程碑独立聚合对象与显式任务归集（多对多 + 可选唯一主里程碑），实现生命周期、验收快照、健康度与汇总指标口径，并上线 `/milestones` 真实管理页面。

## 1. 数据模型（Migration v4）

- `milestone`：`id` PK（`ms_<16hex>`）、`workspace_id`、`project_id`、`title`、`goal`（目标内容）、`owner_id`（负责人，默认可为创建者）、`target_day`（YYYY-MM-DD 可空）、`lifecycle`（`'not_started'|'active'|'pending_acceptance'|'achieved'|'canceled'`，默认 `'not_started'`）、`acceptance_criteria`（验收标准文本）、`acceptance_mode`（`'manual'|'auto'`，默认 `'manual'`）、`membership_mode`（本期仅支持 `'explicit'`）、`acceptance_version`（默认 1，重开递增）、`acceptance_snapshot_json`（达成时冻结的成员与指标快照，重开清空，可空）、`version`（乐观锁，默认 1）、`created_by`、`created_at`、`updated_at`、`archived_at`（软归档可空）。
- `milestone_task`：`milestone_id`、`task_id`、`relation_role`（`'primary'|'member'`，默认 `'member'`）、`required`（默认 1）、`exempted`（默认 0，显式豁免）、`exempt_reason`、`created_at`、`updated_at`，PK `(milestone_id, task_id)`。
- 部分唯一索引 `UNIQUE(task_id) WHERE relation_role = 'primary'`：保证一条任务全局最多一个主里程碑；设某里程碑为主归属时在同一事务内把该任务其他主归属降为 `'member'`。
- 归档里程碑只置 `archived_at`，**不删除任务也不删除关联行**；已归档里程碑禁止成员变更与生命周期流转（恢复归档不提供或后续扩展，本期 `includeArchived=true` 可查只读归档详情——提供 `PATCH` `restoreArchived` 不必做，保持简单）。

## 2. 权限与版本控制

- 读列表/详情/成员列表：任务所属 project 对 actor 可见（`canReadProject` 且 `project.status === 'active'`），否则 404 `not_found`。
- 创建里程碑：`canEditProjectTasks`（项目 owner/admin/editor）。
- 修改元数据/生命周期/软归档：`canManageProject` 或里程碑 `ownerId === actorId`，否则 403 `PermissionDeniedError`（未读权限仍 404 优先，避免泄露存在性）。
- 成员增删与关联属性变更：`canEditProjectTasks` 或里程碑 `ownerId === actorId`。
- 写操作均要求 `expectedVersion`（创建除外），不匹配抛 `VersionConflictError`（409）。状态/集合规则拒绝抛 `GuardRejectedError`（422 `error: 'guard_rejected'`）。

## 3. 生命周期与验收规则

- 允许流转（同值不变更算元数据更新允许）：
  - `not_started` → `active` / `canceled`
  - `active` → `pending_acceptance` / `achieved` / `canceled`
  - `pending_acceptance` → `active` / `achieved` / `canceled`
  - `achieved` → `active`（重开：`acceptance_version + 1`，清空快照，解锁集合）
  - `canceled` → `active`
  - 其余抛 `GuardRejectedError('invalid_milestone_transition:<from>-><to>')`。
- 达成守卫（进入 `achieved` 时）：所有有效必需任务（`required=1` 且非“已取消且豁免”）`status_category === 'done'`；未豁免的已取消必需任务状态非 `done` 自然阻塞达成。失败抛 `GuardRejectedError('milestone_required_tasks_unfinished')`（不只看完成率，需全部必需任务完成）。
- 达成时写 `acceptance_snapshot_json`：冻结 `{ acceptanceVersion, achievedAt, achievedBy, taskIds, taskVersions, summary, acceptanceCriteria }`；写审计与 outbox `milestone.achieved`。
- 自动达成：`acceptance_mode === 'auto'` 且当前 `lifecycle` 为 `'active'` 或 `'pending_acceptance'`，在成员或豁免变更后若 `effectiveTotal > 0` 且全部必需任务完成（`remainingRequiredCount === 0` 且 `unexemptedCanceledCount === 0`）则自动进入 `achieved` 并写快照。
- 成员锁定：里程碑 `lifecycle === 'achieved'` 时，链接增删、必需标记/豁免变更均拒绝 `GuardRejectedError('milestone_achieved_locked')`，需先重开。

## 4. 任务归集规则

- 只能关联**同一工作空间同一项目**且未归档（`archived_at IS NULL`）的任务；跨项目或不存在/已归档任务抛 `ValidationError('task_not_in_project:<taskId>')`（400）。链接前校验任务当前项目，不信任前端传入。
- `POST /milestones/[id]/tasks` 支持：
  - `taskIds: string[]`：加入已有关联则幂等保留（按 payload 更新 `primary` 可选）；`primary: true` 使这批任务以该里程碑为主归属。
  - `newTasks: Array<{ title: string }>`：里程碑内快速建任务（同事务调 `createTaskInTransaction` 创建默认 `Task` 类型任务于该 `project_id` 并建立关联，写入 payload 不支持的 title 走原逻辑）。本期支持 `newTasks` 原子事务（better-sqlite3 嵌套事务为 savepoint）。
- 关联属性 `PATCH /milestones/[id]/tasks/[taskId]`：`primary?: boolean`（true 设主、false 降为 member）、`required?: boolean`、`exempted?: boolean`、`exemptReason?: string`（设为 `true` 时若无既有 `exemptReason` 且本次也未传非空 reason 则 400 `exempt_reason_required`）。
- `DELETE /milestones/[id]/tasks/[taskId]`：只删除关联行，任务本身不删除；写审计记录被移除的 taskId 与前后指标。

## 5. 汇总与健康度口径（`computeMilestoneSummary`）

- 只统计未归档任务，按 `task_id` 去重（PK 已保证，代码再用 Map 去重一次）。
- `totalCount` = 未归档成员总数；`effectiveTasks` = 排除 `status_category === 'canceled' && exempted` 的成员；`effectiveTotal` 为其数量（取消未豁免的必需项自然留在分母中）。
- `completedCount` = effective 中 `status_category === 'done'`；`completionRate` = `effectiveTotal > 0 ? completedCount / effectiveTotal : null`（无任务不显示 100%）。
- `byCategory`：固定返回 `todo/active/waiting/review/blocked/done/canceled` 七个键（按 effective 任务统计）。
- `overdueCount`：effective 且未完成/未取消且 `due_day < todayDay`（默认按 `Asia/Shanghai` 取当天日期字符串，支持注入 `todayDay` 便于测试）。
- `unscheduledCount`：effective 且未完成/未取消且无 `due_day`。
- `unexemptedCanceledCount`：effective 中 `status_category === 'canceled'` 的数量。
- `remainingRequiredCount`：effective 中 `required = 1` 且未完成数量。
- 工作量：`estimatedCount`（非 null estimate 数）、`unestimatedCount`（null estimate 数）、`estimateSum`（`estimatedCount > 0` 时求和，否则 `null`）。
- 健康度 `health: { level: 'normal'|'risk'|'overdue'|'blocked', reasons: string[], isTargetOverdue: boolean }`（与 lifecycle 独立计算）：
  - `lifecycle` 为 `achieved` 或 `canceled` → `level: 'normal'`、`reasons: []`；`isTargetOverdue` 独立计算（未达成未取消且 `target_day < todayDay`）。
  - 优先级：`blocked`（有阻塞任务）> `overdue`（有逾期任务，或已过目标日期且 `target_day` 在今日之前）> `risk`（有未豁免取消任务，或距目标日期 0–7 天且仍有剩余必需任务）> `normal`。`reasons` 记录对应代码与数量。

## 6. REST 接口（根应用与 web-shell 镜像）

- `GET /api/v1/milestones?projectId=&includeArchived=`、`POST /api/v1/milestones`
- `GET / PATCH / DELETE /api/v1/milestones/[id]`
- `GET /api/v1/milestones/[id]/tasks?category=`（服务端按状态类别过滤成员任务列表，任务 JSON 复用 task `toApiRow`）、`POST /api/v1/milestones/[id]/tasks`
- `PATCH / DELETE /api/v1/milestones/[id]/tasks/[taskId]`

## 7. `/milestones` 页面 UI（`MilestonesView`）

- `MilestonesView` 放在 `packages/task-app/src/frontend/components/MilestonesView.tsx`，注册到 `task-app` `module/client.ts`（`PactorShellHost` 会把模块组件合并进所有页面渲染器）。将 shell 本地 `apps/web-shell/src/shell/pages/milestones.yaml` body 替换为 `{ type: MilestonesView }`（sitemap 路径与菜单不变），执行 `build:module` 和 `assemble:modules`。
- 功能：
  - 顶部：项目筛选（全部可见项目或指定项目）、生命周期筛选、含归档开关、`新建里程碑` 表单（名称必填、项目、目标日期 date input、负责人下拉来自 `/api/v1/members`、验收标准与目标内容可选、验收方式 manual/auto）。
  - 里程碑列表卡片/表格：名称、所属项目、生命周期中文标签、目标日期、健康度标签与原因、进度（`completed/effective` + 百分比或“暂无任务”）、逾期/阻塞/未豁免取消数，点选进入详情，提供编辑与归档按钮。
  - 详情面板：
    - 指标卡片（可点击状态类别按钮调用 `GET .../tasks?category=` 服务端过滤成员列表）、验收版本、达成快照摘要（有快照时展示冻结时间与冻结任务数）、生命周期操作按钮（推进、提交验收、确认达成、取消、重开，均带 `expectedVersion`）。
    - 成员任务表格：编码、标题、状态类别、截止日、工作量、主归属/必需/豁免标记；操作：设为主里程碑、取消任务显式豁免（弹 prompt 或内联原因输入？用内联 `window.prompt` 在浏览器可用但 jsdom 测试需 mock — 用内联文本输入或默认调用后端 reason 字段由 UI 输入框提供；设计详情内“豁免原因”小输入框或选中行输入）、移出里程碑（只解绑）。
    - 添加项目已有任务：加载该项目可见任务（`POST /api/tasks/query` 带 `projectId` 过滤），复选未加入的任务 + “设为主里程碑”勾选 → 批量加入。
    - 里程碑内快速建任务：输入标题 → `POST /milestones/[id]/tasks` `{ newTasks: [{ title }], expectedVersion }` 一步完成。
