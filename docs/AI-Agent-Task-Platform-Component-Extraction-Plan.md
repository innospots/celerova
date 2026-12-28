# 任务协作平台组件提取与归属方案（Pactor / Pactor Pro）

- 编写日期：2026-12-28
- 关联文档：`docs/AI-Agent-Task-Platform-Product-Design-v1.1.docx`、`docs/AI-Agent-Task-Platform-Product-Design-v1.1-Analysis.md`
- 目标仓库基线：
  - `pactor`（本地路径 `/Users/Zhuanz/Documents/workspace/pactor`）：**MIT** 开源协议。
  - `pactor-pro`（本地路径 `/Users/Zhuanz/Documents/workspace/pactor-pro`）：**Pactor Pro 商业专有许可**（Innospots），包名 `@pactor-pro/*`。
  - 本平台业务工程（当前 Next.js 16 仓库）：**AGPL-3.0**。

## 0. 归属判断的三条基本原则

1. **依赖方向单向**：`pactor-pro` 依赖 `pactor`（`@pactor-app/ui` 等），不能反向依赖。凡是要被 Pro 组件或业务组件共用的基础原语，必须先放进 `pactor`。
2. **领域无关才进通用组件库**：组件库只接收纯数据 props、输出结构化事件/JSON。凡涉及 SQL 编译、权限判定、事务一致性、状态机守卫执行、租约心跳的逻辑，一律不进 `pactor` 或 `pactor-pro`。
3. **业务应用走 Pactor 官方 Shell 模块包，不硬塞组件库**：Pactor 已提供面向 **Next.js App Router** 的官方模块机制：
   - `@pactor-app/shell`：`AppShell`、`NavigationShell`、`PactorShellHost`、`createRuntimeHandlers`（Next Route Handler 工厂）、`pactor-shell assemble`。
   - `@pactor-app/module-pack`：将业务模块打包为 `dist-module`（Manifest V1 + YAML DSL + client bundle + i18n + 可选 server entry）形式的 npm 包，由宿主构建期装配（参考 `pactor/starters/apps-shell-starter`）。
   - 因此，**统一任务详情壳、任务工作台、设置中心页面**更适合封装为业务 UI 模块包（如 `task-app`），通过运行时插槽接收插件扩展，而不是作为组件塞进 `pactor`/`pactor-pro`。

---

## 1. 适合提取到 `pactor`（开源 MIT）的组件

定位：纯展示、输入、布局与插槽原语。要求零任务/Bot 业务耦合，任何 CRUD 或后台管理系统都能复用。

### 1.1 JSON AST 查询条件构建器（升级现有 `FieldCondition`）

- **落点**：`packages/blocks`（`@pactor-app/blocks`），改造 `FieldCondition`。
- **现状问题**：`FieldCondition` 目前通过 `conditionToStatement()` 生成字符串语句、`statementToCondition()` 解析字符串。字符串格式不适合作为平台统一的 `filterAST`，也不利于嵌套 AND/OR 的安全编译与失效字段检测。
- **提取/改造内容**：增加结构化 AST 输入输出模式（保留原有字符串模式向后兼容）。
- **能力边界**：
  - 输入：字段元数据列表（`fieldId`、`label`、`valueType`、`operators`、`options`）+ 受控 `QueryFilterAst`。
  - 输出：版本化 JSON AST，支持 `and` / `or` 分组嵌套、空值判断、相对日期 token（如 `thisWeek`）、动态变量占位（如 `currentUser`）。
- **复用场景**：过滤标签（SavedQuery）编辑器、字段必填条件配置、状态迁移 guard 配置、自动化触发条件——**一处组件服务四处配置，避免三套规则语言各自为政**。

建议 AST 契约（供参考）：

```ts
export type FilterExpr =
  | { kind: 'group'; op: 'and' | 'or'; children: FilterExpr[] }
  | { kind: 'cond'; fieldId: string; op: string; value?: unknown };
```

### 1.2 通用字段值渲染/输入器（`MetaFieldInput`）

- **落点**：`packages/blocks`（`@pactor-app/blocks`）或 `packages/ui`（纯无状态展示部分）。
- **要解决的问题**：业务需要 10+ 种字段类型（含多选枚举、颜色标签、人员/Bot、单位数字、停用历史值回显）；而 `pactor-pro` 当前 `GanttFieldType` 只有 `text/textarea/number/select/date/switch/checkbox/slider`，选项 `GanttFieldOption` 仅 `{value, label}`，无 `colorToken`、无多选、无人员选择。
- **输入**：`valueType`、`cardinality`（`'single' | 'multiple'`）、`options`（`{value, label, colorToken?, active?}`）、`unit`、`emptyLabel`（区分“未设置”和枚举值“无”）、`value`、`readOnly`、`onChange`。
- **覆盖类型**：短文本、Markdown 长文本、单选枚举、多选枚举/标签、数字（带单位精度）、布尔、日期/日期时间（带时区）、人员/成员引用（选项由调用方通过 props 或异步 loader 提供）、URL/引用。
- **复用场景**：任务详情侧栏、表格行内编辑、筛选条件值输入框、以及 **Pro 的 Kanban / Gantt 自定义字段表单反向复用它**（解决 Pro 表单类型不足的根因）。

### 1.3 字段定义与枚举管理器（`FieldDefinitionEditor` / `OptionListEditor`）

- **落点**：`packages/blocks`（`@pactor-app/blocks`）。
- **与现有组件关系**：现有 `DictionaryEditor` 面向字典项 CRUD（`code/name/status`），不负责字段 schema、值类型与字段类型绑定。新增独立的字段元数据编辑器，并将可复用的枚举选项排序/停用/颜色列表拆成 `OptionListEditor` 子组件。
- **能力边界**：
  - 编辑字段草稿（名称、描述、值类型、单多值、默认值表达式占位、必填时机、支持 filter/sort/group/aggregate/navigation 能力声明）。
  - 枚举选项增删改、拖拽排序、颜色 token 选择、启用/停用开关、停用历史值映射目标选择。
  - 通过 `onSave(draft)` 或 `onOptionsChange(nextOptions)` 把草稿交给业务宿主；组件本身不调死某个后端 endpoint（保留类似 `DictionaryEditor` 的 `endpoint` 可选兼容也可，但优先 `onSave`）。
- **硬约束内置**：已产生数据的字段锁定 `valueType` 编辑（只读展示），枚举停用而非物理删除。

### 1.4 通用插槽容器（`SlotOutlet`）

- **落点**：`packages/runtime`（运行时原语）或 `packages/blocks`（React 包装组件）。
- **对应文档能力**：第 12.2 节固定详情插槽（`detail.main.afterDescription`、`detail.main.beforeArtifacts`、`detail.sidebar.afterProperties`、`detail.tabs`、`detail.actions`、`dialog.registry`）与插件卸载后的只读回退。
- **职责**：
  - 接收 `slot`、`context`、`contributions`（服务端下发的 `{componentId, when, order, binding, readOnly}` 描述数组）与宿主组件注册表（或通过 Pactor ComponentRegistry）。
  - 按 `when`（受控表达式求值）过滤、按 `order` 排序，逐个渲染对应已注册组件。
  - 组件未注册（如插件已停用或前端未装载）时渲染只读 fallback，**不抛异常导致整个任务详情打不开**。
  - 插槽位置白名单校验（不允许插件把组件挂到未开放的核心位置）。
- **通用性**：属于 Server-Driven UI 原生能力，CRM、工单、ERP 详情页都能用。

### 1.5 维度分组选择器（`GroupByPicker`）

- **落点**：`packages/blocks`。
- **输入**：可选字段列表（仅声明了 `group` 能力的字段）、当前分组配置（`fieldId`、`bucketMode`（值/数值区间/日周月日期桶）、`showEmpty`、`sortBy`（自定义/名称/数量）、`direction`）。
- **输出**：分组配置对象变更事件。
- **复用场景**：表格工具栏“分组”、看板列/泳道配置、概览页图表维度选择。内置“未设置（空值单独成组）”选项，呼应文档 4.3.3 空值规则。

### 1.6 保存视图预设管理器（`ViewPresetManager`）

- **落点**：`packages/blocks`。
- **输入**：预设元数据列表（`id`、`name`、`icon`、`isShared`、`sharedScope`、`isDefault`、`updatedAt`）、当前激活 ID、权限布尔标志（`canCreate/canShare` 等，由业务侧根据服务端权限计算好后传入）。
- **交互**：新建、重命名、复制、设为默认、另存为、删除二次确认、共享范围选择 UI、保存/不保存当前布局提示条。
- **边界**：只发出意图事件（`onSaveAs`、`onRename`、`onDelete` 等）或异步 Promise 回调，**不执行查询、不决定用户能否共享数据**。

---

## 2. 适合提取到 `pactor-pro`（商业专有）的组件与增强

定位：高交互复杂度（拖拽、二维网格、时间刻度、大型配置画布）的复合组件。策略是**优先打通现有 Pro 组件的数据/事件接口缺口，再补充少量高通用性的新组件**，避免平行维护两套看板/甘特。

### 2.1 增强 `Kanban`：多维泳道、任意列分组与单卡片增量回调

- **落点**：`@pactor-pro/components`（`src/components/kanban/`），`Kanban` 与 `KanbanBoard` 同步受益。
- **已核实的现状缺口**：
  - `KanbanGroupBy` 写死为 `'status' | 'assignee'`（`types.ts` 第 2855 行），只能按负责人做泳道，不支持按执行者/项目/产品线/任意枚举字段分泳道。
  - 持久化主要依赖 `onCardsChange(cards)` 回传**全量有序卡片数组**，或 `onChange({cards, change})`。多用户协同下业务侧难以从全量数组精确推导单次移动意图。
- **增强接口建议**：

```ts
export interface SwimlaneItemChange {
  itemId: string;
  columnKey: string;
  rowGroupKey?: string;
  previousColumnKey?: string;
  previousRowGroupKey?: string;
  nextIndex: number;
  kind: 'move' | 'add' | 'edit';
}

// 在 KanbanBoardProps / KanbanProps 基础上增加或替换
columnField?: string;                        // 默认按内置 columnId
rowGroupBy?: string | ((item: any) => string[] | string); // 支持多值字段返回数组实现重复投影
onItemChange?: (event: SwimlaneItemChange) => Promise<void> | void; // 支持异步确认失败回滚
cardFieldsRender?: (slotProps: { item: any; field: unknown }) => ReactNode; // 自定义字段展示钩子
```

- **多值标签拖动的处理**：`rowGroupBy` 返回数组时允许一张卡片出现在多个泳道；拖动时触发 `onItemChange` 并携带修饰键或源/目标组信息，业务侧弹出“增加标签还是替换标签”选择并调后端命令，组件受控回滚/刷新。
- **业务解耦**：组件不感知 `task.statusCategory` 或审核守卫，只发 `onItemChange`，Promise reject 时恢复原位置。

### 2.2 增强 `DataGrid`：服务端分组与全局聚合

- **落点**：`@pactor-pro/components`（`src/components/data-grid/`）。
- **已核实的现状缺口**：`DataGrid.tsx` 第 309 行写死了 `const effectiveGroupBy = isServer ? [] : groupByValue;`——**接入服务端数据源（`dataSource`）时分组功能直接失效**。而任务平台要求分页、计数、分组、汇总都在服务端授权后执行，不能把整表拉到前端分组。
- **增强接口建议**：
  - `DataGridRowsRequest` 增加 `groupBy?: string[]`、`expandedGroups?: string[]`、`groupKey?: string`（拉取某分组内子行）。
  - `DataGridRowsResult` 支持分组节点结构（如 `{ groups?: Array<{ key: string; value: unknown; count: number; totals?: Record<string, number | null> }> }`），或扁平 `rowType: 'group' | 'data'` 行协议。
  - `totals` 语义明确为“当前筛选条件下的全局汇总”，而非当前页小计。
- **业务解耦**：业务服务端将 `groupBy` 映射到白名单字段执行 SQL `GROUP BY` + 权限 `WHERE` 条件，组件只负责树形/分组行展示。

### 2.3 增强日历：补齐 `'month'` 月视图

- **落点**：`@pactor-pro/components`（`src/components/week-calendar/`）。
- **已核实的现状缺口**：`CalendarView = 'week' | 'workweek' | 'day' | '3day' | 'agenda'`，无 `'month'`，不满足文档 5.1“月/周/日”要求。
- **增强内容**：
  - `CalendarView` 增加 `'month'`。
  - 月格视图渲染当月日期网格，事件条按开始/结束日期跨格展示或单日截断，超过 N 条折叠为“还有 M 项”点击展开当日列表/agenda。
  - 支持跨日期拖拽改期（复用现有 `moveCalendarEventToDayTime` 与 `onChange` 的 `move` 事件）、“未排期任务”侧栏拖入某日（调用方控制数据源）。
  - 支持 `dateField`（明确当前按 `dueDate` 还是 `startDate` 展示，切换时只换映射不改数据语义）。

### 2.4 增强 `GanttChart` 与轻量范围时间线（`RangeTimeline`）

- **落点**：`@pactor-pro/components`（`gantt-chart` 扩展 + 可新增 `RangeTimeline`）。
- **已核实的现状缺口**：
  - `GanttGrouping` 仅 `'phase' | 'team' | 'owner'`。
  - `GanttTask.milestone?: boolean` 是任务行上的布尔属性，会把 `end` 归一化为 `start`，与文档“里程碑是独立聚合对象、一条任务可关联多个里程碑”冲突。
  - `Timeline` 是活动事件流（`at/actor/title`），不能画日期范围条。
- **增强内容**：
  - `GanttGrouping` 放开为 `string`（`groups` 由调用方任意构造）。
  - `GanttTask` 增加 `rowType?: 'task' | 'milestone'`（或扩展独立 `milestones?: GanttMilestoneMarker[]` 顶层 props 传入合成行），与任务行 ID 命名空间隔离；拖动里程碑节点触发独立回调 `onMilestoneChange({id, targetDate, previousTargetDate})`。
  - 新增轻量 `RangeTimeline`（或直接复用 Gantt 的时间刻度与拖拽条子组件）：只展示日期区间条、按分组/泳道排列、点击下钻、支持拖动改期；依赖线只读展示不强制拖拽编辑。可用于项目时间线、合同履约周期、设备排期。

### 2.5 新组件：状态流转方案设计器（`StatusSchemeDesigner`）

- **落点**：`@pactor-pro/blocks`（复合配置工作台区块）。
- **复用组合**：
  - 左侧状态列表编辑器：状态名称、颜色 token、统一类别下拉（类别枚举由调用方通过 props 传入，不硬编码为任务专用）、起始/终结状态标记、拖拽排序、停用映射选择。
  - 右侧迁移定义：矩阵勾选模式（推荐默认，简洁可靠）或连线图模式（可结合开源 `pactor/packages/graph` 的 Graph 组件做只读/轻交互预览）。
  - 迁移规则附加项（可选折叠面板）：嵌入 `pactor` 的 AST 版 `FieldCondition` 配置 requiredFields/guard 条件表达式、确认策略提示文案。
- **输出**：纯 JSON 方案草稿（版本号、defaultStatus、statuses、transitions）及 `onSave` / `onValidate` 回调；冲突（如无出口非终结状态、不可达状态）做可视化静态提示，**不执行任何迁移权限校验**。

### 2.6 新组件：进度分解与下钻卡片（`ProgressBreakdownCard`）

- **落点**：`@pactor-pro/components`。
- **输入**：纯计算结果展示 props，组件内部不做任务去重或完成率业务计算：

```ts
export interface ProgressBreakdownCardProps {
  title?: string;
  scopeNotice?: string;          // 如“我的可见范围”
  totalLabel?: string;           // 展示已格式化的总数或“暂无任务”
  completionRate?: number | null; // null 表示无有效任务，不显示 100%
  segments: Array<{ key: string; label: string; count: number; colorToken?: string }>;
  metrics?: Array<{ key: string; label: string; value: string | number; tone?: string }>; // 逾期/阻塞/未排期
  onSegmentClick?: (key: string) => void;
  onMetricClick?: (key: string) => void;
}
```

- **复用场景**：里程碑详情汇总头、项目概览、版本发布进度、Sprint 概览。点击色段/指标即触发业务侧叠加筛选条件。

### 2.7 新组件（可选，优先级 P2）：字段访问权限矩阵（`FieldAccessMatrix`）

- **落点**：`@pactor-pro/blocks`。
- **交互**：行是字段（支持按分组折叠、只看敏感字段），列是角色或成员组，单元格切换“不可见 / 只读 / 可编辑”，支持批量行列设置和“附加条件”（内嵌 AST 条件编辑器）。
- **边界**：输出权限矩阵 JSON，不在前端真正拦截数据访问。

---

## 3. 不放进通用组件库的代码与推荐归属

| 内容 | 推荐归属 | 原因 |
| --- | --- | --- |
| `QuerySpec` / `filterAST` 白名单校验与 SQL 编译器 | 业务工程服务端模块（如 `src/modules/query/`），必要时抽为纯 TS 包（如 `@celerova/query-core`） | 安全边界所在（防 SQL 注入、越权字段查询），需紧贴数据库投影表结构与索引 |
| 任务/里程碑聚合算法（`taskId` 去重、取消豁免分母、无任务返回 null、工作量单位检查） | 业务工程服务端领域服务 | 口径必须与业务规则和授权可见集合严格一致，前端组件只消费结果 |
| 状态迁移守卫执行、审核状态机、交付物版本锁定 | 业务工程服务端命令层（Command Handler） | 必须由服务端权威执行并写事务与审计，UI 只做预提示 |
| 统一任务详情抽屉壳（`TaskDetailShell`） | **业务 UI 模块包 `task-app`**（用 `@pactor-app/module-pack` 构建，宿主通过 `@pactor-app/shell` 装配） | 组合了状态命令按钮、属性表单、审核卡片、Run 时间线、评论面板和 `SlotOutlet` 插件插槽，属于完整业务子应用；用 Shell 模块交付可同时获得独立 npm 打包、DSL 页面与路由装配 |
| 默认工作台三栏布局、业务侧栏（项目/里程碑/维度/过滤标签树） | 业务 UI 模块包 `task-app`（复用 Pactor `AppShell` / `NavigationShell`） | 与业务菜单、路由、权限入口绑定，且原方案默认导航尚需定稿 |
| Run 租约发放/续期/超时判定、心跳处理、Bot API Token 签发与哈希存储 | 业务后端 `agent-bridge` 内核 | 并发与凭据安全核心，永远留在服务端私有代码 |
| 内置 6 套预设类型与状态方案的 JSON 数据 | 业务工程种子数据/迁移文件（`presets/`） | 属于产品默认配置内容，不是 UI 组件 |

---

## 4. 依赖关系与建议实施顺序

```text
pactor (MIT)
 ├─ runtime/blocks: SlotOutlet
 ├─ blocks: FieldCondition (增加 JSON AST 模式) ───────────┐
 ├─ blocks: MetaFieldInput (通用字段值输入/渲染) ──┐        │
 └─ blocks: FieldDefinitionEditor / GroupByPicker  │        │
                                                  ▼        ▼
pactor-pro (商业专有)                        复用基础原语，无循环依赖
 ├─ 增强 Kanban (rowGroupBy / onItemChange) ← 复用 MetaFieldInput
 ├─ 增强 DataGrid (服务端 groupBy)
 ├─ 增强 Calendar ('month' 视图)
 ├─ 增强 Gantt (rowType/grouping) + RangeTimeline
 ├─ 新增 ProgressBreakdownCard (纯展示)
 └─ 新增 StatusSchemeDesigner (blocks)     ← 内嵌 FieldCondition AST 模式
                                                  │
业务工程 (AGPL-3.0)                               ▼
 ├─ 服务端 kernel / query / agent-bridge（权限、SQL、状态机、租约）
 └─ 业务 UI 模块 task-app（module-pack 打包）→ 组装上述 Pro 组件 + 详情插槽 SlotOutlet
```

### 推荐执行批次

- **批次 1（P0 前置，改 `pactor`）**
  1. `FieldCondition` 增加 JSON AST 模式（或新增 `QueryFilterBuilder` 复用其行组件）。
  2. `MetaFieldInput` 字段值输入/展示组件。
  3. `SlotOutlet` 插槽渲染器（支持 `when`、排序、未知组件 fallback）。
- **批次 2（改 `pactor-pro` 接口开放性）**
  1. `Kanban` 支持任意字段 `rowGroupBy` 与带 Promise 回滚的 `onItemChange`。
  2. `DataGrid` 支持服务端 `groupBy` 请求与分组结果协议。
  3. `Calendar` 支持 `'month'` 视图。
  4. `GanttChart` 支持 `rowType` 独立里程碑行与自定义 `grouping`，`ProgressBreakdownCard` 新组件。
- **批次 3（业务工程组装 + 按需提新 Pro 组件）**
  1. 在业务工程中先写适配器（QuerySpec↔DataGrid、Task↔Kanban/Gantt、FieldDefinition→MetaFieldInput）跑通 P0 闭环。
  2. 跑顺后再把设置页需要的 `StatusSchemeDesigner`（和可选 `FieldAccessMatrix`）做成 Pro 区块。
  3. 详情抽屉与主工作台稳定后，用 `@pactor-app/module-pack` 封装成 `task-app` 业务模块包，接入 `@pactor-app/shell` 宿主。

---

## 5. 许可证与合规注意事项

1. **代码进入不同仓库即变更许可证**：
   - 一旦合并进 `pactor` 即按 **MIT** 开源发布，任何人都可免费商用与再分发。
   - 一旦合并进 `pactor-pro` 即按 **商业专有许可** 分发，受其 `LICENSE` 条款约束。
   - 提取前确认代码完全由本方原创、不复制业务专有算法与客户数据；从 AGPL-3.0 业务工程中抽取自有代码放入 MIT 仓库需由版权持有人明确授权。
2. **剥离业务标识**：
   - 进入 `pactor` / `pactor-pro` 的组件 props 中避免直接出现 `workspaceId`、`taskId`、`projectId`、`milestoneId` 等强业务字段名；改用 `scope`、`item`、`id`、`group`、`segments` 等通用语义命名。
   - 统一状态类别（todo/active/...）不要硬编码在 `StatusSchemeDesigner` 或 `ProgressBreakdownCard` 内部，通过 `categories` / `segments` props 传入，保证跨领域（如 CRM 线索阶段）可复用。
3. **与业务 AGPL 仓库的边界**：
   - 业务工程通过 npm 依赖方式引用 `@pactor-pro/*`，无需把 Pro 组件源码复制进 AGPL 业务仓库（避免混合版权与商业条款冲突）。
   - Pro 适配层（`src/components/task-views/`）留在 AGPL 业务仓库或闭源插件包内；若未来希望非商业授权用户也能部署核心平台，让适配层在缺少 `@pactor-pro/*` 或缺少 key 时回退到基础开源视图（基于 `@pactor-app/ui` 的 Table/Calendar 实现）。
