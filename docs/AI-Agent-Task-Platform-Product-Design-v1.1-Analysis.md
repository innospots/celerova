# 《AI Agent 原生轻量任务协作平台 V1.1》分析与落地评估

- 分析对象：`docs/AI-Agent-Task-Platform-Product-Design-v1.1.docx`（2026-12-27 评审稿）
- 分析日期：2026-12-28
- 评估范围：产品定位、领域模型、人机闭环、权限与插件架构、工程落地约束、现有 Pactor / Pactor Pro 组件复用核对、许可证兼容性。
- 当前代码库基线：根目录已初始化 Next.js `16.5.3`（App Router + TypeScript + Tailwind CSS 4 + `src/` + pnpm 10），已添加 `LICENSE`（AGPL-3.0），尚无业务代码与 git 提交。

## 外部事实核对记录（非文档自述）

本评估实际查阅了本机源码仓库与 npm registry，以下事实已经验证：

| 项目 | 核实结果 |
| --- | --- |
| Pactor 源码仓库 | `/Users/Zhuanz/Documents/workspace/pactor`，npm `@pactor-app/ui` / `@pactor-app/blocks` 最新为 `1.80.0`；核心包发布版本约 `1.72~1.81` |
| Pactor 整站挂载 | `createPactorApplication().mount()` 内部使用 `createRoot` + `BrowserRouter`（或 `HashRouter`）+ 自带 Admin 外壳 |
| Pactor 嵌入能力 | 已导出 `PactorPage` / `createPactorPage`（`packages/app/src/embedded.tsx`），无路由、无外壳，注释明确支持注入 Next.js `router.push` |
| Pactor Pro 源码仓库 | `/Users/Zhuanz/Documents/workspace/pactor-pro`，含 `packages/components`、`packages/blocks`、`packages/i18n`、`packages/license` |
| Pactor Pro 版本 | 本地 `package.json` 为 `0.2.6`（HEAD 在 `0.2.4` 发布之后，未发布状态）；npm 公网最新为 `0.2.4` |
| Pactor Pro License | 商业许可证（Innospots），离线 Ed25519 校验（`tweetnacl`），运行时不阻断仅警告 |
| Cordis npm 版本 | `latest` 为 `4.0.0-rc.16`（候选版），`next` 为 `4.0.0-beta.5` |

---

## 1. 总体判断

V1.1 是一份完成度较高、边界意识清晰的立项与总体架构设计稿。核心思路成立：**任务内核保持小而完整，AI Agent 与人共用同一身份与命令体系，业务差异通过元数据（字段/类型/状态方案/查询 AST）和前后端插件吸收。**

- 最扎实的部分：四个状态维度解耦、细粒度的权限与聚合口径、自定义字段存储与投影方案。
- 最大落地风险：不在业务逻辑本身，而在于：
  1. 文档假设的 Monorepo（`apps/web` Vite SPA + `apps/server`）与当前已建 Next.js 工程形态冲突。
  2. 视图组件对 `pactor-pro` 商业包的依赖，带来数据契约适配缺口、商业 License 分发约束和打包体积问题。
  3. 标称“轻量”的 P0 实际包含了一整套企业级任务平台内核，范围依然偏大。

---

## 2. 核心设计概览

### 2.1 产品定位与反目标

- 定位：面向人和 Bot 的统一任务工作空间；对话是主要入口之一而非唯一入口；同一份任务数据支持列表、表格、看板、泳道、甘特、时间线、日历、概览等多视图。
- 反目标：不复制 Asana 的复杂组织配置，不做通用低代码、通用 BPMN、插件市场、Agent 训练/模型运营平台或“AI 公司管理”。
- 部署目标：默认单 Node 进程 + SQLite + 本地文件，不强制 Redis/Kafka/K8s；生产可切 PostgreSQL/MySQL 与独立 worker。

### 2.2 V1.1 强化的元数据内核

- **独立属性字典 `FieldDefinition`**：稳定 `fieldId` / `optionId`；内置字段与自定义字段统一契约；字段类型禁止直接修改；枚举停用不删历史值；字段绑定多个任务类型（`TypeField`）而不重复定义。
- **任务类型与状态方案**：6 种预设类型（Task / Feature / Bug / Test / Review / Request），每种类型绑定状态方案 `StatusScheme`（含 `transitions`、guards、requiredFields）；跨类型汇总统一映射到 7 个状态类别：`todo / active / waiting / review / blocked / done / canceled`。
- **里程碑独立聚合**：`Milestone` 不再是任务或甘特菱形标记，而是阶段目标对象；默认通过 `MilestoneTask` 显式多对多归集任务（可选一个主里程碑），支持目标日期、验收、快照冻结和健康度计算。
- **五类组织方式区分清晰**：
  - 项目（归属与主要隔离边界）
  - 字段维度导航（`fieldId` + 分桶/枚举值 → 侧栏子项）
  - 过滤标签（命名后的 `SavedQuery`，纯查询，**与写入任务的 Label 标签严格区分**）
  - 状态分组（`statusId` 或 `category`）
  - 里程碑引用
  - `SavedQuery`（条件 AST）与 `SavedView`（`queryId` + 视图布局）分离，导航项只存引用，同一查询可切换多视图。

### 2.3 人机闭环与 Agent 协议

- **四个状态维度严格分离**：
  - `Task` 业务状态（按类型状态方案）
  - `Run` 执行状态（queued / running / waiting_input / waiting_approval / succeeded / failed / lost 等）
  - `Interaction` 反馈状态（open / answered / resolved / expired / canceled）
  - `Review` 审核状态（pending / approved / changes_requested / withdrawn，绑定交付物版本）
- 执行协议：原子 `claim` 获取 Run + 租约（leaseExpiresAt / attempt）→ 心跳与事件上报 → 结构化提问/等待反馈 → 提交带版本号的 `Artifact` → 人或独立 Bot 审核（必需人工不可由 Bot 替代）。
- 可靠性：幂等键 `idempotencyKey`、乐观锁 `version`、有界重试；过期租约的晚到结果只存历史不覆盖当前任务；人工接管解除旧租约。

### 2.4 权限、插件与 AI 语义契约

- 权限：空间角色（Owner/Admin、Member、Guest）× 项目角色（Admin、Editor、Viewer）× 任务关系（创建者/负责人/执行者/协作者/审核者/关注者）+ 字段敏感级 + 单任务邀请。空间管理员对私有项目默认不隐式可见；先授权过滤再聚合。
- 插件：后端 Cordis 为唯一服务端装配机制；前端通过 Pactor registry 装载受信任组件与贡献描述（`enabledContributions`）。浏览器不执行服务端 Cordis，也不自行提升命令权限。
- 一份命令 Schema 同时服务 UI Action、REST、MCP Tool 和 AI Tool；AI 上下文只包含授权后的字段与组件语义摘要，插件数据视为不可信内容（防提示词注入提权）。

---

## 3. 设计上的亮点（应在实现中保留）

1. **不把 Run 成功当业务完成**：`Run.succeeded` 不自动推进任务状态，审核锁定 `artifactVersion`；重交产生新版本。
2. **自定义字段存储方案务实**：不动态 `ALTER TABLE`，核心列直存 + 自定义字段类型化 JSON + 行式投影表 `task_field_value_index`（同事务写入、按字段建组合索引、多值一值一行、聚合按 `taskId` 去重），非常适合 SQLite。
3. **聚合与统计边界严谨**：
   - 空有效任务集合显示“暂无任务”而非 100%。
   - 多值分组区分“唯一任务数”与“分组出现次数”。
   - 数字 `null` 不当 0 参与均值；无估算工作量单独计数。
   - 里程碑界面可对非完整权限用户标“我的可见范围”，但正式达成由服务端按完整成员集合判定。
   - 过滤标签字段失效时报错提示修复，禁止静默忽略条件导致结果集扩大。
   - `currentUser` 与相对日期由服务端按时区解析，不固化保存者身份或日期。
4. **持久化 Outbox 与进程内事件分工明确**：业务写入、活动、outbox 同一事务提交；Cordis 进程内事件只用于本地通知；SSE 支持按序号断线补拉。
5. **诚实的未验证声明**：明确标注竞品未做付费实测、指标未压测、接口与 YAML 是提案而非已实现功能、不声称 55 项 Pactor 组件全部实现。

---

## 4. 视图与协作组件方案（基于 Pactor Pro）

核心视图组件来自商业包 `@pactor-pro/components` 与 `@pactor-pro/blocks`，自带 Vitest 测试、DSL 注册和模板（如 `templates/pages/agent-kanban-*`、`agent-gantt-*`、`data-grid`）。

### 4.1 视图映射表

| 文档视图/模块 | 选用组件 | 包与 DSL 注册名 | 匹配度与说明 |
| --- | --- | --- | --- |
| 表格 / 列表（TaskList） | `DataGrid`（推荐）或 `DataTable` | `@pactor-pro/components` / `DataGrid` | 支持行内编辑、排序/筛选/分组、汇总 `aggregate`、CSV/XLSX 导出。内置服务端数据源接口 `DataGridDataSource.getRows({start, end, sort, filters, search, signal})` 返回 `{rows, rowCount, totals}`，便于对接后端 `QuerySpec`。仓库中没有名为 `TaskList` 的现成组件。 |
| 看板 | `Kanban`（纯主体，无顶栏）<br>`KanbanBoard`（带项目切换、筛选弹层、分组栏） | `Kanban`（components 包）<br>`KanbanBoard`（blocks 包） | 拖拽、WIP 列上限、子任务、标签、负责人泳道、自定义字段表单。可先看 `agent-kanban-custom` 模板。 |
| 甘特 | `GanttChart`（基础甘特）<br>`GanttTimeline`（带任务编辑抽屉的工作台） | `GanttChart`（components 包）<br>`GanttTimeline`（blocks 包） | 支持 `dependsOn` 依赖线、拖拽改期、day/week/month 缩放、phase/team/owner 分组、自定义字段表单。 |
| 日历 | `WeekCalendar` / `CalendarBoard` | `@pactor-pro/components`，同名 | 支持拖动改期、缩放时长、`editorMode="external"`。**缺少月视图**：`CalendarView` 仅 `'week' \| 'workweek' \| 'day' \| '3day' \| 'agenda'`，与文档要求的“月/周/日”有缺口。 |
| 范围时间线 | 无直接对应组件 | — | `Timeline` / `ActivityTimeline` 实际是**事件/活动流**（`at`/`actor`/`title`/`detail`），适合任务详情的 Activity，不是按日期范围排布的计划时间线。范围时间线建议复用 `GanttChart` 变体或轻量自研。 |

### 4.2 可复用的审核与 Agent 协作组件

`pactor-pro` 中有大量与本文档人机闭环高度契合的组件，建议优先复用而非自研：

- **审核与确认**：`ApprovalCard`、`ApprovalGates`、`DecisionCard` → Review 审核卡片、AI 变更确认弹层、工作台待审核卡片。
- **计划草稿预览**：`AgentPlan` → `PlanDraft` 预览与确认（对应 AC01）。
- **评论与动态**：`CommentsPanel`、`CommentThread` → 任务详情评论与线程；`ActivityFeed`（blocks 包）→ 动态流。
- **Bot 运行与接管**：`AgentMonitor`、`AgentInbox`、`AgentQueue`、`AgentHandoff`、`AgentSteering`、`AgentCheckpoints`、`AgentTrail` 等。
  - 使用约束：只嵌入“任务详情 Run 面板”“消息中心”“成员轻量详情”，不要堆砌成文档明确反对的“大型独立 Agent 运营中心”。

### 4.3 组件接入统一内核的适配点（必须处理的契约差异）

1. **优先级枚举不一致**：文档用 `normal`，Kanban 类型为 `'urgent' | 'high' | 'medium' | 'low' | 'none'`。适配器必须做 `normal ↔ medium` 双向映射。
2. **泳道分组维度有限**：Kanban `groupBy` 仅支持 `'status' | 'assignee'`。文档要求的按执行者/项目/产品线/标签泳道不直接支持，需扩展 `useKanbanModel` 或自研泳道壳。看板 `columns` 由调用方传入，按单类型 `statusId` 或跨类型 `statusCategory` 生成。
3. **拖拽与编辑持久化**：
   - Kanban `onCardsChange` 每次回传全量有序卡片数组；`onChange({cards, change})` 携带单次变更 `change`（`cardId`、`columnId`、`previousColumnId`、`kind`）。
   - 集成策略：受控传入当前页任务，监听 `onChange` 提取变更并调用单条 `task.update` / 状态迁移命令（带 `version` 乐观锁），禁止用前端全量数组覆盖后端。审核守卫、多值标签“增加/替换”策略均在服务端命令层执行，失败回滚卡片位置。
   - 建议设 `editorMode="external"`：点击卡片走 `onSelectedCardChange`，新建走 `onCreateRequest`，统一打开平台自己的任务详情抽屉（保证字段权限、插件插槽、审核状态集中控制，不用各视图内置编辑器各自为政）。
4. **自定义字段配置是文档契约的子集**：
   - `fieldMap` 可映射内置字段名；`fields`（`GanttFieldConfig`）支持 `text/textarea/number/select/date/switch/checkbox/slider`，选项 `GanttFieldOption` 仅 `{value, label}`（无 `colorToken`、无独立稳定 `optionId` 与值分离、无多选枚举、无人员选择器专用类型）。
   - 完整字段体验（停用枚举回显、多选枚举、字段级权限脱敏、颜色 token）需平台自有字段渲染器或在详情抽屉中统一实现。
5. **甘特里程碑语义映射**：`GanttTask.milestone: boolean` 是行内菱形标记（`end` 归一化为 `start`），不是文档的 `Milestone` 对象。
   - 适配方式：把 `Milestone` 映射为合成行（`id: "ms:" + milestoneId`、`milestone: true`、`start = end = targetAt`），拖动合成行调用里程碑改期接口而非任务改期接口。
   - `dependsOn` 仅映射任务依赖（`Relation`），前后端都要做环检测。

### 4.4 需要补的 3 个小缺口

- 日历月视图（或评审确认以 `agenda` 替代首版月视图）。
- 非负责人维度的泳道分组（执行者/项目/产品线/标签）。
- 按项目/里程碑/负责人展示日期范围的时间线视图（基于 Gantt 变体实现）。

---

## 5. 关键工程风险与冲突

### 5.1 Next.js 与 Pactor 宿主形态冲突（最先决策）

- 文档 10.2 建议 `apps/server`（Node 托管静态 Web + API）+ `apps/web`（Vite + Pactor SPA）；当前仓库已是根目录 Next.js 16 App Router。
- 若直接调用 `createPactorApplication().mount()`，其内置 `BrowserRouter` 与 Admin 外壳会和 Next.js App Router 冲突。
- 解决办法（见第 7 节推荐方案）：纯 React 组件直接使用，或在需要 DSL 页面处用无外壳的 `PactorPage` / `createPactorPage` 嵌入并注入 Next.js `router.push`。
- 若使用 `*.page.yaml`：Pactor 靠 `@pactor-app/vite-plugin` 编译 YAML import，Next.js（Turbopack）默认不支持。嵌入式场景直接传 `pageDsl` JSON 对象或走 HTTP loader 绕开。
- Cordis 在 Next.js 中的生命周期：
  - dev 模式 HMR 下需将 Cordis root 挂到 `globalThis` 防重复实例化。
  - ESM 模块缓存不可真正卸载：插件安装/升级/停用后进程内 `dispose` 只能撤销订阅和注册表项，彻底清除代码需重启 Node 进程。部署脚本（`bin/start/stop/migrate`）应明确“插件变更触发重启”。

### 5.2 Cordis 版本与插件运行时

- Cordis npm `latest` 为 `4.0.0-rc.16`（RC 阶段），DeepSeek Harness 亦处预览期。必须在阶段 0 锁定确切版本并做兼容测试，不跟随 `latest`。
- MVP 仅安装可信插件（符合文档 12.4），同进程不做租户级代码沙箱；文档也明确“不把 Cordis context 当安全沙箱”。

### 5.3 P0 范围过大与规则语言膨胀

- 文档 P0 同时包含：空间/项目/任务邀请/字段四层权限、字段字典与投影、类型与状态迁移守卫、里程碑汇总、字段维度导航、AND/OR 嵌套过滤 AST、列表/看板、Chat 计划确认、Run 租约/反馈/审核、REST/MCP、备份恢复。体量远超一般 MVP。
- 系统内并存三套规则表达：字段 `validation`、状态 `transitions`（guards / requiredFields / allowedActors）、查询 `filterAST`。若不共用同一套受控 AST 与求值器，容易长成文档反对的“通用低代码平台”。
- 复用提示：`@pactor-app/blocks`（开源包）的 `FieldCondition` 组件支持条件组编辑器，但其 `conditionToStatement()` 输出字符串语句；必须直接读取结构化 `FieldConditionValue` 并转换为平台 `filterAST`，禁止拼接 SQL 或字符串表达式。

### 5.4 存储与查询细节缺口

- **多数据库抽象**：SQLite 默认 + PG/MySQL 可选，JSON 自定义值与无外键设计对查询构建层要求高。建议尽早选定 Kysely / Drizzle，并以真实双数据库集成测试兜底，不把“切库”留到后期。
- **无外键、不跨域 JOIN 的成本**：跨实体权限过滤（项目成员 + 任务关系 + 字段敏感权限 + 标签 + 自定义投影表）在应用层组装容易产生 N+1 查询，需要专门设计查询编译器，把权限条件下推为 SQL `WHERE` / `EXISTS`。
- **规则未闭环的小项**：
  - 字段级 `permission` 与 `filter/sort/group/aggregate` 叠加时的执行策略（无权限字段既不可见也不允许作为过滤/聚合条件，文档已规定原则，需查询编译器强制）。
  - `audit_event` 量大的 SQLite 膨胀与保留归档策略。

---

## 6. 文档内部不一致与 V1.2 待修订清单

| 问题 | 文档中的冲突表现 | 修订建议 |
| --- | --- | --- |
| AI 对话位置不一致 | 图 1、图 11 画在顶部通栏（`WORKSPACE / AI CHAT`）；7.1 正文与 9.1 图 4 为右侧可折叠栏 | 统一为右侧可折叠 Chat 面板，顶部只放快捷唤起入口 |
| 左侧默认导航有 4 个版本 | 3.2 表（工作台/项目/任务视图/消息/成员/设置）≠ 5.3.4 正文（含里程碑、过滤标签，无成员/设置）≠ 图 11（无工作台/成员/设置）≠ 图 4（有保存视图，无里程碑/过滤标签） | 定义唯一默认菜单树及用户个性化折叠/固定规则 |
| 里程碑 `relationRole` 未解释 | 4.2 对象表出现 `MilestoneTask.relationRole`，正文无取值与业务说明 | 补充定义（如必需/参考/交付主关联）或移除冗余字段 |
| “阻塞”双重语义 | 状态类别有 `blocked`，系统投影又有只读“阻塞标志” | 明确阻塞标志是派生自 `category=blocked` 还是来自依赖阻塞；若来自依赖，命名需区分 |
| 修改任务类型后的历史字段 | 仅写“保留只读历史”，未说明是否参与筛选/分组/聚合及存储位置 | 明确不再绑定类型的字段不进入默认筛选/聚合，仅在详情历史区只读展示（或显式勾选“包含历史值”） |
| 配图形式 | 16 张图中 14 张为英文 ASCII 字符框图转 PNG（部分箭头对齐粗糙），与中文正文混排 | 立项评审后重绘为 Mermaid/SVG 正式架构图与中文标注 |

---

## 7. 许可证与商业合规（AGPL-3.0 × Pactor Pro）

当前仓库已采用 **AGPL-3.0**，而 `@pactor-pro/*` 采用 **Pactor Pro Commercial License**（Innospots 版权所有），两者叠加需注意：

1. **Pactor Pro 许可条款要点**：
   - 一个 license key 覆盖一个主体（个人或单一组织），可用于不限数量的最终产品（End Products），买断制永久有效、永久更新。
   - 禁止公开分享 license key；禁止把软件（源码或编译产物）作为 UI kit、模板库、组件库或“主要价值即该软件本身”的产品进行再分发、转售或许可证转授；禁止移除或绕过 `@pactor-pro/license` 验证机制。
2. **运行时行为（已核实源码）**：
   - 主强制点在分发层 registry 门控；运行时 `warnIfUnlicensed` 无 key 时仅 dev/prod 控制台警告一次，**不阻断功能、无水印或降级**。
   - key 解析顺序：`setLicenseKey()` → `process.env.PACTOR_PRO_KEY` → 浏览器 `localStorage`。
   - SSR 安全（包内有 `ssr.test.tsx`），无 `window`/`localStorage` 环境自动跳过。
3. **工程合规要求**：
   - 本地 `.env` 存放 `PACTOR_PRO_KEY`（已被 `.gitignore` 忽略），严禁硬编码进源码、YAML 模板或提交到公开仓库。
   - 前端打包时若 key 需要在浏览器侧读取，注意任何打进客户端 bundle 的值都是公开可见的——不得将组织 license key 暴露给无权知悉的外部租户；且**不要把包含 Pactor Pro 源码/编译产物的前端静态资源或 Docker 镜像作为开源仓库的公共 Release 构件随意分发**（分发给最终客户自用与分发给第三方的边界建议在商业采购合同中书面确认）。
4. **架构缓解策略**：
   - 采用文档第 12 章的插件化思路：将 `pactor-pro` 视图封装在独立的“Pro 视图适配插件包”中，核心任务内核不硬编码依赖专有组件。
   - 无商业授权的部署环境提供基础降级视图（如基于开源 `@pactor-app/ui` Table/Calendar 或简单自研列表），Pro 插件仅在已授权环境启用。这样既保护商业包边界，也让 AGPL 核心仓库保持干净的依赖关系。

---

## 8. 工程落地建议与阶段 0 计划

### 8.1 工程宿主方案对比

| 方案 | 架构形态 | 优缺点 |
| --- | --- | --- |
| **方案 A：Next.js 单应用为主（推荐）** | 保留根目录 Next.js 16；REST/SSE/Webhook/MCP 走 Route Handlers（或自定义 server 挂载）；任务看板/甘特/表格直接在 Client Component 中使用 `pactor-pro` React 组件；设置页/详情插件插槽按需用 `PactorPage` 嵌入；Cordis 服务端单例装配 | 复用已建工程、路由、构建与单进程部署（`next start`）；不用维护两套前端路由与外壳；符合文档“单服务默认”目标 |
| **方案 B：文档原 Monorepo** | 改为 pnpm workspace：`apps/web` 用 Vite + Pactor 标准 SPA，`apps/server` 独立 Node 服务；废弃当前根目录 Next.js | 100% 贴合 Pactor YAML Vite HMR 与文档目录示例；但放弃 Next.js 生态，且与当前仓库已建工程冲突 |

**推荐方案 A 的理由**：主工作区视图交互密集（拖拽、改期、复杂乐观锁回滚），直接写 React + 调统一命令客户端比绕 Pactor YAML `events → action` 链路更直接可控；Pactor DSL 用在“设置中心配置页、字段/类型管理页、插件详情扩展卡片”这类声明式受益最大的地方性价比最高。

### 8.2 建议的目录映射（基于方案 A）

```text
src/
  app/                    # Next.js 页面与 Route Handlers (/api/v1/*, /mcp)
  modules/
    kernel/               # 领域服务、命令/查询总线、权限策略、审计、outbox
    persistence/          # SQLite (Drizzle/Kysely)、迁移、task_field_value_index、仓库
    query/                # 统一 filterAST 校验与 SQL 编译、聚合与分组
    agent/                # Run / lease / heartbeat / interaction / adapter
    plugin-host/          # Cordis 装配与 registry 包装、贡献点类型
  components/
    task-views/           # pactor-pro 适配层（见 8.3）
    task-detail/          # 统一任务详情抽屉 + 固定插槽
    chat/                 # AI Chat 面板（@pactor-app/chat 或 Pro AIComposer）
packages/
  plugin-sales/           # 示例销售线索插件（验证不改内核扩展）
```

### 8.3 阶段 0 优先实现的 3 个适配器

1. **`QuerySpec` ↔ `DataGridDataSource` 适配器**：
   - `getRows` 的 `{start, end, sort, filters, search}` 映射为 `QuerySpec`（`cursor/offset`、`sort`、`filterAST`），返回 `rows / rowCount / totals`。
   - 注意 `DataGridFilters` 是 `Record<string, string | string[]>` 扁平结构，仅承接表格列头简单筛选；复杂的 AND/OR 组合过滤标签在页面工具栏解析后通过独立参数传入服务端合并，不硬塞进 `DataGridFilters`。
2. **`Task` ↔ `Kanban` / `GanttTask` 字段与枚举映射器**：
   - 双向 `normal ↔ medium`、`columnId`（statusCategory 或 statusId）↔ `statusId`、`labels`/`labelIds` 与 `priority` 映射。
   - 事件提取：从 `onChange({cards, change})` 与 `GanttTasksChangeEvent` 中定位变更项生成命令输入（携带 `expectedVersion`）。
3. **`FieldDefinition[]` → 视图 `fields` / 详情表单 Schema 映射器**：
   - 过滤掉无权限字段，映射可用子集给内置表单，复杂类型交给详情抽屉自研控件。

### 8.4 阶段 0 PoC 验证清单（Gate）

在进入完整 P0 开发前，用最小实现验证以下 5 项全部通过：

1. **Cordis 锁定版本**：在 Next.js 服务端（`globalThis` 单例）跑通命令注册、字段贡献注册、`dispose` 清理；验证 dev 热重载不重复注册。
2. **视图适配闭环**：同一批授权任务在 `DataGrid`（分页/排序/汇总）与 `Kanban`（拖拽改状态）渲染；拖拽触发后端命令，模拟审核拦截 409 时 UI 正确回滚；切换 `SavedQuery` 后两视图数据一致。
3. **SQLite 事务与投影**：一个事务内同时写 `task`、`task_field_value_index`、`activity`、`outbox`；实现受限 `filterAST`（enum 单多选、文本包含、日期相对区间、状态类别）到参数化 SQL 的编译器并通过权限越权负向测试。
4. **插件契约贯通**：写一个最小“销售线索”插件，不改内核注册类型/字段/详情卡片（用 `PactorPage` 或 React registry slot）和命令；同一命令可由 REST、MCP Tool 和 UI 按钮调用，共享权限与审计。
5. **外部 Bot 闭环脚本**：模拟 Bot 完成 `claim`（租约）→ 心跳 → `Interaction` 提问并等待人工回复 → 提交 `Artifact` v1 → 审核退回（`changes_requested`）→ 提交 v2 → 审核通过 → 校验任务状态按规则推进、旧版本仍可查。

### 8.5 许可证与版本执行项

- 明确安装方式：npm 公网锁定 `@pactor-pro/components@0.2.4`、`@pactor-pro/blocks@0.2.4`；若需本地 `0.2.6` 未发布特性，使用 `file:`/`link:` 并在本地先执行 `pnpm build` 生成 `dist`。
- Next.js `next.config.ts` 配置 `transpilePackages`（含 `@pactor-pro/*` 及本地 link 的 `@pactor-app/*`）。
- 正确引入样式：`@pactor-pro/components/styles.css`（及 `tokens.css`）、`@pactor-pro/blocks/styles.css`，放在 Tailwind 之后或校验 `@layer` 优先级。
- 控制打包体积：`@pactor-pro/blocks` 根入口关联白板（`@quickdrawjs/core`）与 Office 预览（`@file-viewer/preset-office`）等重依赖，虽然 `sideEffects` 已配置，仍建议用按需封装模块并跑 `next build` 检查首屏 bundle 体积。
- 确认商业 License 的采购主体、key 保管人，以及包含 Pro 编译产物的自托管安装包交付边界。
