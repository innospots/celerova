# Celerova `task_factor` 目标态重构与产品原型工程方案

> 状态：已实施（当前产品原型基线）
>
> 日期：2027-01-02
>
> 范围：目标工程脚手架、目录边界、依赖技术选型、现有页面结构预览、产品原型运行方式与开发规范
>
> 当前交付目标：在不丢失现有产品页面结构的前提下，完成可运行、可交互、页面数据全部通过 Mock 端点提供、可继续演进而无需推翻的前端产品原型
>
> 依据：`comlino/AGENTS.md`、`comlino/examples`、`comlino/skills/cml-check/references`、Pactor Module/Pactor Runtime 契约，以及 Celerova 当前产品行为与 `.impeccable/design.json`

## 1. 方案结论

1. 直接按目标结构建立新工程，不把 Next.js、`web-shell`、`task-app`、`task-core` 或旧 SQLite 模块的运行时和目录结构带入新工作区，也不设计新旧并存、兼容层、双写或逐页替换。但现有工程的完整前端页面结构、路由层级、信息架构、分栏、页内视图、弹窗、页签、视觉语言、文案和关键交互是本次原型的迁移基线，必须保留并在新 Portal 中逐页可预览；删除的是旧运行框架和旧包归属，不是现有产品页面结构。
2. 当前阶段交付产品原型，不交付真实后端。页面端所需业务数据全部通过 Mock 数据提供：页面经 feature API 和契约访问真实 `/api/**` 路径，由 Comlino 宿主交给 `@celerova/prototype-api` 或扩展自己的原型 server，再由确定性 fixture 与进程内 Store 返回。页面组件不得内嵌业务假数组、不直接 import fixture，也不判断“是否 Mock”。
3. Mock 是端点背后的实现，不进入浏览器组件。后续真实后端替换 Mock 时，页面结构、导航、请求路径和契约保持不变；原型不是静态截图或写死数据的展示稿。
4. 主工程采用一个 Portal 壳和基础产品模块：`@celerova/console` 提供基础产品界面，`@celerova/prototype-api` 提供基础产品的原型端点与内存数据，`@celerova/contracts` 提供基础产品的共享接口契约，正式阶段再由 `@celerova/core` 提供基础领域能力。功能扩展不装入主工程 `packages/`，而是通过插件机制独立交付并接入。
5. 功能扩展不是本仓库 `packages/` 下的业务子包。每个功能扩展是独立开发、独立版本、独立构建和独立发布的插件工程，源码可以放在顶层 `plugins/<name>/`，也可以放在外部独立仓库；它可同时交付契约、Cordis 后端组件、端点、Pactor 前端模块、页面、资源和迁移。宿主只通过 Comlino 的 `validate → pack → install → plan → apply` 生命周期安装和启停制品，基础产品源码不依赖任何具体功能扩展。
6. 浏览器使用 Vite、React、Pactor 与 Comlino 原生 Modules。工作台、编辑器、看板等复杂交互以 `src/clients` 中的原生 React 为主线；标准列表、表单和设置可以使用 Pactor 页面 YAML/DSL，也可以全部使用 React，不把页 DSL 作为前置条件。Pactor/Comlino 所需的 manifest、sitemap 和资源元数据仍按规范保留。
7. 工程只保留目标依赖和实际启用的模块。目标工程的模块归属目录以 `README.md` / `.gitkeep` 保留结构骨架；尚未启用的能力只允许有占位文件，不放可执行业务代码、`package.json`（`core`）、假接口、业务数据库配置或迁移。

## 2. 当前目标与边界

### 2.1 当前目标

- 页面端所需要的数据全部走 Mock 数据链路：既有页面的列表、详情、统计、看板、甘特、日历、消息、设置项和 AI 计划预览都调用端点，不在组件中写死业务数据。创建、编辑、拖拽、筛选、分页、评论等操作通过 Mock 写端点更新同一份内存状态，使页面行为可连续验证。
- 先固定可长期沿用的工程目录、包边界、扩展装配方式、依赖规则和代码规范。
- 用一个命令启动完整 Portal；Mock 后端与前端运行在同一 Comlino 开发宿主内。
- 完整保留现有工程的前端页面结构，并按第 2.3 节的页面清单迁移到 `@celerova/console`，保证开发启动后可以直接预览每个页面及其页内结构，而不是只看少量代表性示例。
- 以现有产品为基线，保持页面信息层级、视觉语言、主要操作、状态反馈和关键交互，不借重构缩减页面、面板或流程。
- 覆盖加载、空、错误、无权限、不存在和依赖能力不可用等状态，避免只做静态成功页。
- 用 `@celerova/prototype-api` 验证 Cordis 后端组件装配，用 `@celerova/console` 验证 Pactor 页面/客户端模块装配；另用独立测试插件夹具验证功能扩展可以整体交付自己的契约、端点、页面和贡献。

### 2.2 当前不做

- 不设计或创建业务数据库表、ORM Entity、真实迁移和种子数据导入。
- 不实现生产级业务规则、并发控制、审计、真实身份存储、令牌、外部系统集成或自动化执行。
- 不迁移旧数据，不做双写、在线灰度、兼容 API 或旧 URL 重定向层。
- 不保留 Next.js、Next App Router、Server Actions、`web-shell`、`task-app`/`task-core` 的旧包归属、旧 Pactor Shell 装配脚本或旧 SQLite store；这些旧运行时和目录不进入目标工程。现有页面结构必须按第 2.3 节迁入 `@celerova/console`，不能把“移除旧框架”执行成“删除现有页面”。
- 不部署生产环境，不设计容器、集群、备份、监控和高可用。
- Comlino 运行框架若在锁定版本中必须使用自带控制面存储来引导会话、角色或扩展锁，只使用框架提供的原型本地存储（当前为 `.data/comlino/control.db`）；`pnpm-lock.yaml` 中出现的 `better-sqlite3` 属于该控制面的传递依赖，不是 Celerova 业务持久化。不创建 Celerova 业务表，也不把产品页面数据写入其中。基础产品数据来自 `prototype-api`，扩展页面数据来自该扩展自己的原型 server。

这些边界不通过临时代码桥接。真实后端开始建设时，以各自对应的同一份接口契约替换原型实现，不在现有页面中逐步加入真实数据库调用。

### 2.3 现有前端页面结构预览基线

现有工程的页面结构是目标原型的交付清单，不只是视觉参考。以下页面和页内结构必须在 `@celerova/console` 中逐页可访问、可操作、可用 Mock 数据预览，不能只保留少量示例页，也不能把三栏工作台、详情页、页签、弹窗或列表视图降级成静态占位。

| 页面 / 路由 | 必须保留的现有页面结构 | 页面端 Mock 数据域 |
| --- | --- | --- |
| 登录 `/login` | 品牌说明与登录表单的分栏结构、提交中与失败反馈、成功后进入工作台 | 登录会话、当前用户 |
| 工作台 `/workspace` | 顶部空间/搜索/快捷新建条；左侧工作台、我的任务、项目、保存视图、消息、成员、设置导航；中间今日工作/我的任务/待审核页签、筛选排序、快捷新建、可编辑任务表和项目进度/风险摘要；右侧与当前范围绑定的 AI 对话与计划预览 | 工作空间、项目、成员、任务、里程碑、计划预览、任务创建与状态命令 |
| 项目 `/projects` | 项目范围切换；概览、列表、泳道、甘特、日历五种视图；项目视图、成员、进度、设置分区；项目详情弹窗；项目内 AI 计划预览 | 项目、项目成员、任务、里程碑、字段与标签、计划预览、任务命令 |
| 任务视图 `/tasks/board` | 保存视图与筛选区、看板/列表和 Agent 视图切换、任务创建、自定义字段编辑、任务详情、运行记录与审核面板、`?taskId=` 深链打开 | 保存视图、任务查询与命令、字段、标签、成员、运行记录、审核 |
| 任务详情 `/tasks/detail` | 三栏结构：左侧返回/核心状态/项目/标题/统计/进度/属性与状态流转；中间目标、步骤或子任务、交付审核、协作/运行记录/关联页签及插件槽；右侧权限与审核卡、动态时间线和插件槽；弹窗/抽屉槽 | 任务详情、项目、成员、子任务、评论、关注、活动、运行记录、关联、审核与状态流转 |
| 里程碑 `/milestones` | 里程碑列表、新建与编辑、详情、目标与验收统计、完成率/逾期/未排期指标、关联任务的添加/移除/主归属/豁免、状态流转与归档 | 里程碑、关联任务、项目、成员与里程碑汇总 |
| 消息 `/messages` | 五类消息分类与未读数、未读筛选、已读/未读、稍后处理、订阅偏好、跳转关联任务 | 通知列表与计数、已读/稍后处理命令、订阅偏好 |
| 成员 `/members` | 成员统计、类型筛选、成员名册、刷新和设置入口 | 工作空间成员、角色与类型统计 |
| 设置 `/tasks/settings` | 字段与标签、状态方案设计、字段权限矩阵三个独立分区及快速跳转 | 字段定义、标签、状态方案、角色与字段权限 |
| 主题设置 `/settings/themes` | 主题、颜色模式和导航外观的预览与保存 | 外观设置读取与更新 |

- “保留页面结构”指把现有页面、布局、组件区域、路由层级和交互迁入 `@celerova/console` 的 `src/clients`/最小 `src/pages` 入口；不保留旧 Next.js/web-shell 应用、旧模块装配脚本或旧后端。已有页面若不在上表，迁移盘点时必须补入清单，不能遗漏。
- 表格中的每个页面和页内结构都必须能从 Portal 导航、页面内入口或明确的详情深链打开；隐藏的详情页通过列表、看板、日历、消息等真实入口进入。原型验收不得用“后续再做”“仅示意一个页面”替代。
- 每个页面端数据域都必须有对应契约和 Mock 端点，数据通过 `/api/**` 进入页面；Mock fixture 与 Store 只存在于 `prototype-api` 或扩展 server。页面可以计算纯展示派生值，但不能自行拥有一份业务数据源，也不能直接调用旧工程接口。
- Mock 数据必须足以让页面初始打开即呈现完整的真实产品密度，并支持通过 Mock 写端点验证关键交互；空、加载、错误、无权限等状态由确定性端点条件触发，不以删除既有结构来简化原型。

## 3. 目标架构

### 3.1 代码依赖

```mermaid
flowchart LR
  P["apps/portal"]
  UC["console/client"]
  SC["console/server*"]
  PA["prototype-api"]
  BC["@celerova/contracts"]
  K["@celerova/core*"]
  XC["extension/client"]
  XS["extension/server"]
  XK["extension contracts"]

  P --> UC
  P --> XC
  UC --> BC
  PA --> BC
  SC --> BC
  SC --> K
  XC --> XK
  XS --> XK
  XC -.-> BC
  XC -.-> UC
  XS -.-> K
```

- `*` 表示正式后端阶段才实现的部分；当前原型以 `README.md` / `.gitkeep` 保留目录结构占位，不建立可运行包或可执行代码。
- 依赖箭头只表示编译和发布依赖；实线是使用该能力时的必需依赖，虚线是按需依赖。Portal 通过部署配置装配服务端扩展，因此图里不画 Portal 到 `prototype-api` 或正式 server 的编译依赖。
- 图中的 `extension/*` 表示独立插件工程构建出的运行单元，不表示主仓库 `packages/` 下的子目录；插件源码可以位于本仓库可选目录 `plugins/<name>/`，也可以位于外部独立仓库。插件可以在自己的分发包里用 package exports 暴露契约和 Pactor 前端模块，但它的版本、构建和安装生命周期独立于 Portal 主工程。
- `console/client` 只消费基础契约；`prototype-api` 在原型期实现基础契约，`console/server` 在正式阶段实现同一批基础契约。消费者与实现方互不 import。
- 功能扩展拥有自己的公开契约；扩展客户端和服务端共同依赖该契约。扩展客户端需要调用基础产品接口时才依赖 `@celerova/contracts`，需要接入基础页面插槽时才依赖 `@celerova/console` 公开的贡献入口。
- 扩展服务端在正式阶段可以按需复用 `@celerova/core` 的公开服务，但不得依赖页面、客户端或 HTTP 契约实现。其他模块调用扩展接口时，只依赖该扩展公开的契约入口。
- `@celerova/core` 不依赖 HTTP 契约，也不知道 Pactor、React 或页面 DTO。正式端点适配层负责在 HTTP 契约与核心服务输入/输出之间映射。

### 3.2 运行时调用

```mermaid
flowchart LR
  B["console 页面 / 扩展页面"] --> H["Comlino/Pactor 宿主<br/>HTTP Adapter、页面与资源校验"]
  H --> PM["prototype-api 或扩展原型 server<br/>当前原型"]
  PM --> MS["进程内 Store + fixture"]
  H --> FS["console/server 或扩展正式 server<br/>正式阶段"]
  FS --> K["core / 扩展服务"]
  K --> DB["正式阶段持久化"]
```

- `apps/portal` 只负责应用配置、组合根、框架认证壳、导航装配和浏览器宿主。
- `@celerova/console` 是基础产品界面模块，不持有数据库，也不拥有所有未来页面。功能插件可以把组件放进基础页面插槽，也可以在自己的模块中拥有完整页面。
- `@celerova/prototype-api` 是原型专用的基础后端模块，只包含 Cordis 组件、Mock 端点、内存状态和假数据。它不拥有前端页面，不提供数据库，也不被基础页面直接 import。
- `@celerova/contracts` 是基础产品接口的纯契约包；扩展自己的接口使用扩展公开的契约。契约不依赖 React、浏览器、Node、Cordis、数据库或具体实现。
- Comlino 负责扩展发现、生命周期、HTTP 宿主、页面与资源授权、数据域、会话和 UI 模块装配；Celerova 不新建第二套插件加载器或路由框架。
- 原型预览必须真实经过宿主 HTTP 链路：`页面 → feature API → 契约 → /api/** → 当前端点提供者 → 内存 Store/fixture`。即使数据全部是假的，浏览器仍然发起真实端点请求，不从组件、页面静态文件或旧工程后端跨层取数。
- 原型期和正式期在浏览器端使用相同页面、路径和契约。差别只在宿主把请求交给哪个已安装的端点扩展，以及该 handler 背后是内存 Store 还是正式服务。
- 同一组基础契约在同一时刻只能有一个端点提供者。`prototype-api` 与正式基础端点实现不能同时加载，避免重复路由和不确定的数据来源。

## 4. 目标工程总目录

```text
celerova/
├── apps/
│   └── portal/                         # 唯一 Portal 壳和组合根
├── packages/
│   ├── contracts/                      # @celerova/contracts
│   ├── console/                        # @celerova/console（含 src/server 正式后端占位骨架）
│   ├── core/                           # @celerova/core*（正式后端阶段实现；当前为 README/.gitkeep 占位）
│   └── prototype-api/                  # @celerova/prototype-api
├── plugins/                            # 本地独立插件源码根；当前仅 README.md 占位
│   └── <name>/                         # 需要时创建：每个子目录是一个独立插件工程
├── extensions/                         # 已安装插件制品，由扩展管理器维护
├── config/
│   ├── extensions.portal.yaml          # 只列实际启用扩展
│   └── extensions.portal.lock.yaml     # 框架生成
├── tests/
│   ├── e2e/
│   ├── visual/
│   └── fixtures/                       # 仅测试实际需要的扩展/组合夹具
├── docs/
├── scripts/                            # 构建和检查，不放运行时代码
├── pnpm-workspace.yaml
├── package.json
└── pnpm-lock.yaml
```

- `*` 表示正式后端阶段才实现的目录。当前产品原型已经建立这些目录的骨架，但只放 `README.md` / `.gitkeep` 占位文件：不建立可运行包、不包含可执行 TypeScript/JavaScript，也不进入 workspace 构建或运行时。
- 上述目录只列工程一级归属；每个模块的完整目录、可选目录和文件职责统一在第 5 章定义，不在两处维护两份细节。
- `packages/` 只承载 `@celerova/contracts`、`@celerova/console`、`@celerova/core` 和 `@celerova/prototype-api` 这些基础产品模块，不再建立 `packages/extensions/`，也不把所有功能扩展做成 `packages/` 下的基础产品子包；确有本地插件开发需求时，其源码放在顶层 `plugins/<name>/`，否则放在外部独立仓库。
- `plugins/` 是本地独立插件源码根，已创建并放置 `README.md` 说明；只有当前工程确实承载某个独立插件项目时才创建 `plugins/<name>/` 子目录，插件也可以完全不放进本仓库。`plugins/<name>` 不是基础产品子包，不共享基础模块的业务代码，由第 5.8 节规定工程内部结构。
- `extensions/` 是 Comlino 管理的运行期安装目录，按扩展 id/version/digest 保存打包后的不可变制品，属于生成状态并加入 gitignore；尚未安装任何插件时该目录可以不创建。`plugins/` 是源码，`extensions/` 是安装结果，两者不能混用，后者也不能被业务代码 import。
- `packages/core` 是目标架构中的基础产品领域模块，不是被移除的包。当前原型阶段已创建其目录骨架，只包含 `README.md` 和 `.gitkeep`，不创建 `package.json`、`extension.yaml`、配置或可执行源码；当前由 `prototype-api` 返回假数据，`core` 不进入构建、运行或 workspace 依赖图。正式阶段再由 `core` 承载领域规则、服务、仓储、事务和迁移，并由 `console/server` 与需要复用基础能力的扩展 server 通过公开入口调用。
- `packages/console/src/server` 和 `packages/console/resources/i18n` 同样已保留目录骨架，只含 `README.md` / `.gitkeep`；`packages/contracts/test` 也保留测试目录占位。正式阶段再填入端点适配、资源消息与测试，业务数据库和迁移目录仍只在正式阶段按真实需求创建。
- 未启用的可选能力只在确有内容时创建实现目录。例如只有原生 React 页面时不写完整 DSL 页面，但仍按 Pactor 模块契约保留最小页面入口和 `sitemap.yaml`；没有 OpenAPI/视觉资产则不创建对应目录。
- 旧 `src/app`、`src/modules`、`apps/web-shell`、`packages/task-app`、`packages/task-core` 不属于目标工程，只作为页面行为和视觉基线。

## 5. 模块依赖与目录结构规范

主工程中的基础产品模块是 pnpm workspace package。功能扩展则是独立插件工程：它的源码可以位于 `plugins/<name>/` 并在本地开发时由 pnpm workspace 发现和构建，也可以来自外部独立仓库；无论放在哪里，都不改变它作为独立制品的归属和生命周期。其分发包通常包含 `package.json` 以便暴露 Pactor 前端模块和公开契约，但安装形态仍由扩展管理器维护。基础产品模块也可以使用 Comlino 的清单参与宿主装配，但它们由宿主版本统一维护，不是可独立安装的业务插件；“基础模块”和“功能扩展”的区分依据是所有权与生命周期，而不是目录名或是否有 `package.json`。两类工程都遵守同一套内部职责划分：根目录只放必需的 manifest、构建配置和元数据，运行时代码放 `src/`，测试放 `test/`；客户端、服务端和测试 tsconfig 只在对应 target 存在时创建。下面目录树标注为条件目录的内容只有真正具备对应能力时才出现，外部只能通过公开入口引用，禁止深路径 import。

### 5.1 模块依赖矩阵

| 模块 | 依赖谁 | 提供什么 | 禁止依赖或承担 |
| --- | --- | --- | --- |
| `apps/portal` | Comlino/Pactor、已启用前端模块的公开构建产物 | 组合根、配置、应用级导航、宿主、全局视觉 token | 业务规则、页面 feature、接口契约、fixture、任何后端实现 |
| `@celerova/contracts` | TypeScript/TypeBox 等纯工具 | 基础产品的 URL、方法、资源码、schema 和类型 | React、Pactor、Node、Cordis、HTTP Server、数据库、fixture |
| `console/client` | 基础契约、Comlino/Pactor 前端能力 | 原生 React/可选 DSL 页面、交互、页面资源和扩展插槽 | 后端实现、浏览器 Mock 分支、`prototype-api`、`core`、`console/server` |
| `console/server`（正式阶段） | 基础契约、`core` 公开服务、Comlino 服务端能力 | 基础产品端点的正式路由绑定与 handler | React、`prototype-api`、`console/client` 内部、核心业务表 |
| `prototype-api` | 基础契约、Comlino/Cordis 服务端能力 | 基础产品端点的原型绑定、内存 Store、fixture，以及当前生效的基础资源声明 | React/Pactor、`console` 内部、`core`、业务数据库、功能扩展实现 |
| `core`（正式阶段） | 框架基础能力和自身领域模块 | 领域模型、业务服务、仓储、事务、迁移 | HTTP 契约、路由和 DTO、Pactor、React、`prototype-api`、`console` |
| 独立扩展 `contracts` | TypeScript/TypeBox 等纯工具 | 该扩展公开的 URL、方法、资源码、schema 和类型 | 扩展服务端/client 实现、fixture、数据库 |
| 独立扩展 `client` | 本扩展契约、按需的基础契约、Pactor 前端能力、按需的 `console` 公开贡献入口 | 作为插件模块向宿主贡献的页面、组件、动作和消息 | 扩展 server 实现、其他扩展内部、`console` 内部、Node/数据库 |
| 独立扩展 `server` | 本扩展契约、宿主服务端能力、按需的 `core` 公开服务 | 作为插件组件向宿主贡献的端点、扩展自有业务服务及资源声明 | 扩展 client、`console`、其他扩展实现、框架 IAM 内部 |

只允许通过公开入口依赖，禁止跨包或跨扩展引用 `src/**`、`dist/**` 深路径。同一契约的消费者与提供者、不同端点提供者之间互不 import；Portal 只按配置装配已安装的客户端插件，扩展客户端只能按需依赖 `console` 的公开贡献入口。把 `plugins/*` 放进 `pnpm-workspace.yaml` 只用于本地发现、开发和打包，不代表基础产品模块可以依赖插件；`apps/` 和 `packages/` 的 manifest 不得把具体插件包列为运行时/开发依赖。扩展前端模块只由安装/构建流程按配置和 lock 加入宿主可解析范围。依赖门禁需要检查循环、深引用、浏览器包引入 Node、`contracts` 引入框架、扩展越过公开契约，以及 `core` 引入 HTTP/Pactor/React。`@celerova/console` 后续同时包含客户端和服务端入口时，必须通过独立 package exports 和 tsconfig 隔离，浏览器构建不得带入 `server` 入口或其依赖。

### 5.2 契约归属

- 基础产品接口统一放在 `@celerova/contracts`，由 `console/client` 消费，由 `prototype-api` 在原型期实现，由 `console/server` 在正式阶段实现。
- 功能扩展拥有自己接口的契约，放在独立扩展工程的 `src/contracts` 并通过其分发包公开入口导出。扩展的 `client` 与 `server` 共同依赖该契约；契约随插件版本一起发布，不让所有扩展接口都堆进基础 `@celerova/contracts`。
- 一个 HTTP 操作只有一份契约定义；路径、方法、operationId、请求/响应 schema、错误、访问策略和资源码都以该契约为唯一来源。实现方不能另写一份 DTO、路径常量或资源码。
- 契约不可包含 fixture、ORM 字段、React props、Cordis 服务对象或可变的当前用户状态。
- 页面路由、页面 ID、菜单和页面访问策略由 Pactor sitemap/page 资源声明；`resource-catalog.yaml` 只提供资源码的展示分组，不承担授权或资源码定义。API 与页面共享的资源码来自契约常量并由当前生效的后端扩展注册。
- 资源声明跟随实际提供端点的后端扩展：原型期由 `prototype-api` 为基础产品 API 和基础页面需要的资源码执行 `registrar.resources(...)` 并提供目录；正式阶段由 `console/server` 接管同一批资源码。功能扩展只声明自己的资源。资源目录中的每个码都必须已经注册，资源码本身不随实现替换而变化。
- 只有前端、没有后端的扩展不能伪造 `registrar.resources(...)`；它的页面若需要资源授权，应引用提供该能力的后端扩展公开的资源码，或者把自身做成拥有 server 的全栈扩展；否则只能使用 public/私有页面策略。
- 契约是描述值、静态类型和运行时 schema，不是基类。实现方引用契约并提供 handler；可以共用通用的 `bind(contract, handler)` 注册工具，但不能通过继承契约生成实现类。

### 5.3 `prototype-api` 的替换与删除

| 阶段 | 端点实现 | handler 背后 | 资源声明与目录 |
| --- | --- | --- | --- |
| 当前原型 | 基础产品：`@celerova/prototype-api`；功能扩展：各自 server | 确定性 fixture + 进程内 Store | 基础资源随 `prototype-api`；扩展资源随扩展 server |
| 正式后端 | 基础产品：`console/server`；功能扩展：各自 server | `core` / 扩展业务服务 + 持久化 | 随各自正式 server 声明，沿用相同资源码 |

替换时保持契约、页面路由、资源码和浏览器请求不变：正式端点使用相同契约注册相同路径，在 Portal 配置中停用 `prototype-api` 并启用 `console/server`，重新构建和启动，随后删除 `prototype-api` 包、它的资源目录、消息、fixture 和内存 Store。两个实现不能同时加载，避免重复路由。

`console/client` 不 import `prototype-api`，因此代码上可独立删除原型包；但若没有替代端点，页面请求会失去提供者。`prototype-api` 只实现基础产品契约，不是所有功能扩展的万能 Mock 服务；扩展自己的端点在原型期由其自己的 server 用内存实现，正式阶段再替换为自己的服务。`prototype-api` 不接收真实 `core` 实现或数据库代码。

### 5.4 `apps/portal` 目录规范

```text
apps/portal/
├── config/
│   ├── application.dev.yaml
│   └── bootstrap/                      # 原型固定身份与角色，由 Comlino 官方 bootstrap 装配
├── public/
├── src/
│   ├── server/
│   │   ├── main.ts
│   │   └── yaml/
│   │       ├── sitemap.yaml             # 应用级路由和导航唯一来源
│   │       ├── layouts/                 # 仅真实存在的外壳布局
│   │       └── pages/                   # 仅 Portal 自有的登录/首页等外壳页
│   └── web/
│       ├── main.tsx
│       ├── host/                        # Comlino/Pactor 宿主、会话范围与 HTTP Adapter
│       │   ├── App.tsx
│       │   ├── CelerovaNavigation.tsx
│       │   ├── http-adapter.ts          # 浏览器唯一 fetch 边界
│       │   └── ...
│       └── styles/
│           ├── tokens.css
│           └── global.css
├── index.html
├── vite.config.ts
└── package.json
```

- `src/server/main.ts` 只创建 Comlino 应用和装配扩展，不注册业务端点。
- `config/application.dev.yaml` 使用 Comlino 支持的 `dev` profile；产品原型是应用组合与扩展提供者选择，不自定义框架不识别的 profile 名称。
- `src/server/yaml/sitemap.yaml` 只声明 Portal 外壳页面和导航；需要使用扩展页面时用全局 `pageId` 引用，不复制业务页面 DSL。模块 sitemap 中的菜单字段不生效。
- `src/web/host/App.tsx` 只连接 Comlino/Pactor 宿主、全局 Provider 和页面装载，不写 feature 逻辑；`host/` 只放宿主适配、请求凭据/CSRF 语义和会话数据域镜像，不定义业务 DTO；`src/web/host/http-adapter.ts` 是浏览器唯一直接调用 `fetch` 的位置。
- `styles/tokens.css` 是全产品公开的视觉变量；业务组件不另建色板。

### 5.5 `@celerova/contracts` 目录规范

```text
packages/contracts/
├── src/
│   ├── shared/
│   │   ├── contract.ts
│   │   ├── errors.schema.ts
│   │   ├── ids.ts
│   │   ├── pagination.schema.ts
│   │   ├── resources.ts
│   │   └── schemas.ts
│   ├── task/
│   │   ├── task.schema.ts
│   │   ├── update-task.contract.ts
│   │   └── index.ts
│   ├── project/                        # 其余基础 feature 按相同方式组织：
│   │   └── ...                         # agent、appearance、capability、collaboration、field、
│   │                                   # field-access、label、member、milestone、navigation、
│   │                                   # notification、review、run、saved-query、status-scheme、
│   │                                   # workspace
│   └── index.ts
├── test/
└── package.json
```

- 一个 `<action>-<feature>.contract.ts` 只定义一个 HTTP 操作；共享实体 schema 放 `<entity>.schema.ts`。例如 `task/update-task.contract.ts`。
- `<feature>/index.ts` 只 re-export 该 feature 的公开契约；根 `index.ts` 不包含实现逻辑。
- 资源码、稳定 ID 类型和错误码在契约层导出；YAML 目录和 mock 端点使用同一值，由测试核对。
- 契约测试检查唯一 operationId、路径冲突、schema 自洽和导出的公共面，不连接 Handler 或内存 Store。契约包不得导入 React、Pactor、Node、Cordis、服务端宿主或具体实现。

### 5.6 `@celerova/console` 目录规范

```text
packages/console/
├── extension.yaml
├── pactor.module.json
├── resource-catalog.yaml              # 仅正式阶段有资源声明时创建
├── resources/i18n/                    # 当前为 .gitkeep 占位；正式阶段需要服务端文案时补齐
├── src/
│   ├── clients/
│   │   ├── index.tsx
│   │   ├── shared/
│   │   │   ├── api/                     # 契约描述符与宿主 HttpAdapter 绑定
│   │   │   ├── components/
│   │   │   ├── hooks/
│   │   │   ├── models/
│   │   │   └── styles/                  # 语义变量之上的分层样式文件
│   │   └── task/                        # 其余基础 feature 同构，只创建实际需要目录
│   │       ├── components/
│   │       ├── models/                  # 按需
│   │       ├── api/                     # 按需
│   │       ├── hooks/                   # 按需
│   │       └── task.messages.ts         # 按需
│   ├── pages/
│   │   ├── sitemap.yaml
│   │   └── *.page.yaml                  # 每个独立路由的最小页面入口
│   └── server/                         # 正式后端阶段实现；当前仅 README.md 与 .gitkeep 占位
│       ├── contributions.ts
│       ├── component.ts
│       └── task/
│           ├── component.ts            # 有独立生命周期/服务时创建
│           ├── endpoint/
│           │   ├── update-task.endpoint.ts
│           │   └── register-task-endpoints.ts
│           ├── domain/vo/task.vo.ts
│           ├── mapper/task.mapper.ts
│           └── index.ts
├── test/
└── package.json
```

- `pactor.module.json` 明确设置 `clientEntry: src/clients/index.tsx`、`yamlRoot: src/pages`、`sitemap: sitemap.yaml`。Pactor 不限定客户端目录名，但入口路径必须与真实目录、package exports 和 tsconfig 一致。
- `clients/index.tsx` 只汇总真实前端贡献；没有组件、动作或 DSL 文案时不导出空对象。
- `src/clients` 和 `src/pages` 必须覆盖第 2.3 节的全部现有页面及页内结构；目录树中的 `task/` 只是 feature 组织示例，不表示原型只实现任务或只保留一个示例页面。
- `clients/shared` 只放至少两个 feature 共用的组件、请求适配和样式，禁止放业务查询。
- `clients/<feature>/api` 只把 `contracts` 的路径和类型绑定到宿主 adapter；不定义 DTO、schema 或用例。
- 当前基础产品样式统一位于 `clients/shared/styles/*.css`，按共享布局、工作台、看板、详情、里程碑、消息、设置和外观分层，只消费 Portal `styles/tokens.css` 中的语义变量；新增独立组件可按需使用 CSS Modules，但不得引入第二套色板或主题系统。
- 只要构建 Pactor 前端模块就存在 `src/pages/sitemap.yaml`，其中只声明模块页面路由；`.page.yaml` 仅为真实页面创建。DSL 页面保留完整页面定义，React 页面只为独立路由和页面授权保留最小入口。
- 当前原型没有 `resource-catalog.yaml` 和实际资源消息；基础产品的运行时资源声明由 `prototype-api` 持有。`resources/i18n` 与 `src/server` 已保留目录骨架，但不含可执行代码或消息文件；正式阶段再由 `console/server` 声明同一批资源并同时补齐目录与消息。
- `src/server` 当前只保留 `README.md` 与 `.gitkeep` 结构占位，禁止放入 TypeScript/JavaScript 实现，也不能被 Portal、浏览器构建或 `prototype-api` 导入。正式阶段只放基础产品端点绑定、请求到领域调用的映射和响应 VO 映射，业务规则留在 `core`；一个端点文件只注册一条路由，feature 通过 `register-<feature>-endpoints.ts` 汇总注册。

### 5.7 `@celerova/prototype-api` 目录规范

```text
packages/prototype-api/
├── extension.yaml
├── resource-catalog.yaml
├── resources/i18n/                     # 仅资源标签或错误需要翻译时创建
├── src/
│   ├── contributions.ts
│   ├── component.ts
│   ├── register.ts                     # 汇总全部基础 feature 端点注册
│   ├── shared/
│   │   ├── contract-binding.ts         # bindContract 通用契约绑定
│   │   ├── prototype-state.ts          # 汇总 feature fixture 与小型原型配置
│   │   ├── prototype-store.ts          # 每个应用实例独立持有
│   │   └── mock/
│   │       ├── fixture-slice.ts        # 不可变快照切片克隆
│   │       └── seed.generated.ts       # 确定性生成式数据快照
│   └── task/
│       ├── endpoint/
│       │   ├── get-task.endpoint.ts
│       │   ├── update-task.endpoint.ts
│       │   └── register-task-endpoints.ts
│       ├── mock/
│       │   ├── task.fixture.ts
│       │   └── task.store.ts
│       └── index.ts
├── test/
└── package.json
```

- `endpoint/<action>-<feature>.endpoint.ts` 一文件一个路由，只引用基础契约并通过 `bindContract` 把请求转给本 feature 的内存 Store；`register-<feature>-endpoints.ts` 只导入并调用各端点注册函数，不直接包含 `bindContract(...)` 或路由声明。
- 当前基础产品共有 97 个契约与 97 个对应 Mock 端点，契约、端点数及 feature 注册由结构测试核对。
- `mock/<entity>.store.ts` 拥有该实体的进程内状态；同 feature 的读写端点共享同一个 Store。
- `shared/mock/seed.generated.ts` 是不可变、确定性的生成式演示数据快照；`shared/mock/fixture-slice.ts` 通过 `structuredClone` 提供切片。各 feature 的 `mock/<entity>.fixture.ts` 只负责从该快照中克隆自己负责的数据行，`shared/prototype-state.ts` 汇总 feature fixture 与小型原型配置（外观、状态方案、字段权限等）。`appearance`、`capability`、`field-access`、`status-scheme` 没有独立 fixture，直接使用原型配置。
- `mock/<entity>.fixture.ts` 不包含页面文案、UI 状态或直接导出给浏览器的数据。
- `contributions.ts` 注册基础产品 API 和基础页面所用的资源码、消息等启动前声明，`resource-catalog.yaml` 只提供对应的展示分组；目录中的每个码都与契约和 `registrar.resources(...)` 一致。
- 这里不重复定义 request/response/schema/资源码，不增加 `domain`、`service`、数据库或迁移等长期后端分层；正式业务逻辑写进未来 `core`，不写进原型包。

### 5.8 功能扩展工程规范（独立插件工程）

功能扩展是独立的插件工程，不属于 Celerova 主仓库的 `packages/`。它的源码可以放在本仓库顶层 `plugins/<name>/`，也可以放在外部独立仓库；放在 `plugins/` 时，根 `pnpm-workspace.yaml` 可以通过 `plugins/*` 将其纳入同一工作区，用于本地依赖解析、开发、测试、构建和打包。workspace 成员身份只服务本地开发，不改变插件作为独立扩展的版本、构建、发布、安装、锁定、启停和卸载生命周期，也不使基础产品模块依赖它。下面目录使用 `plugins/<name>/` 表示，外部仓库采用相同结构；插件的构建产物再由 Comlino 安装到主工程的 `extensions/` 运行目录，宿主运行时不从 `plugins/` 源码路径直接加载扩展。可运行模板、前端暂存打包和完整生命周期命令见 [`docs/extension-authoring.md`](./extension-authoring.md)。

判断一个能力是不是功能扩展，不取决于它是否含 `package.json` 或是否被某个包管理器分发，而取决于它是否通过独立扩展清单声明身份、依赖、版本和贡献，是否能以完整能力单独构建、安装、锁定、启用、升级和卸载。`package.json` 在这里只是 Node/Pactor 的发布载体，不是把扩展变成主工程内置包的依据。

```text
plugins/<name>/                           # 或外部独立仓库中的同名工程根目录
├── extension.yaml
├── package.json
├── pactor.module.json                  # 只有 Pactor 前端时存在
├── resource-catalog.yaml               # 只有本扩展声明资源时存在
├── resources/i18n/                     # 仅服务端消息/资源标签需要时
├── public/                             # 仅模块静态资源需要时
├── migrations/                         # 仅正式阶段需要持久化时
├── config/                             # 仅确有可配置项时
├── src/
│   ├── contracts/                      # 仅对外提供 API 时；通过 exports 公开
│   │   └── <feature>/
│   │       ├── <entity>.schema.ts
│   │       ├── <action>-<feature>.contract.ts
│   │       └── index.ts
│   ├── server/                         # 仅增加后端能力时
│   │   ├── contributions.ts
│   │   ├── component.ts
│   │   └── <feature>/
│   │       ├── component.ts            # 有独立生命周期/服务时创建
│   │       ├── endpoint/
│   │       │   ├── <action>-<feature>.endpoint.ts
│   │       │   └── register-<feature>-endpoints.ts
│   │       ├── service/                # 扩展自有业务能力
│   │       ├── domain/
│   │       │   ├── entity/             # 仅正式阶段自持数据时
│   │       │   ├── model/              # 仅需要独立领域模型时
│   │       │   └── vo/                 # 需要独立响应 VO 时
│   │       ├── repository/             # 仅正式阶段自持数据时
│   │       ├── mapper/                 # 仅非平凡映射
│   │       └── index.ts
│   ├── clients/                        # 仅增加 React/自定义客户端贡献时
│   │   ├── index.tsx
│   │   ├── shared/
│   │   └── <feature>/
│   │       ├── components/
│   │       ├── models/
│   │       ├── api/
│   │       ├── hooks/
│   │       ├── <feature>.messages.ts
│   │       └── styles.css              # 可选；独立样式模块也可用 CSS Modules
│   └── pages/                          # 有 Pactor 前端模块时
│       ├── sitemap.yaml                # 模块路由声明，不承载应用菜单
│       └── <feature>/*.page.yaml       # 仅真实页面
└── test/
```

- 上述是可组合的能力目录，不是每个插件必须全部具备。只有扩展对外提供 API 才创建 `src/contracts` 并通过 package exports 公开；只调用基础 API 的扩展依赖 `@celerova/contracts` 的公开包名和兼容版本范围，不依赖主工程源码路径。插件位于本地 workspace 时可以由 pnpm 解析工作区内的公开包，但它交付给宿主的仍是带明确依赖范围的插件制品。
- 只有增加后端才创建 `src/server`；只有增加 Pactor 前端才创建 `pactor.module.json` 和 `src/pages/sitemap.yaml`。原生 React 或自定义组件/动作才创建 `src/clients`；纯 DSL 页面模块可以没有 `src/clients` 和客户端 bundle。页面文件只在确有页面时创建，React 页面只保留最小 `.page.yaml` 入口。
- 有客户端入口时，`clientEntry` 指向 `src/clients/index.tsx`；纯 DSL 模块不声明客户端入口和 `./client` 导出。Pactor 前端模块统一设置 `yamlRoot: src/pages`、`sitemap: sitemap.yaml`。扩展 id、Pactor module id 和前端 module id 一致。
- 包身份和权限命名使用稳定公开标识：`extension.yaml`、`pactor.module.json` 和前端模块声明同一 dotted lower-case id；资源码遵循 `<extension>.<entity>:<action>`，一个码只有一种含义，不因原型实现或正式实现切换而改名。宿主直接维护的基础前端模块可使用 Comlino 的 `package` 模式；独立功能插件必须使用 `path` 自包含模式，让客户端产物随扩展制品进入 `extensions/`，不依赖宿主 `package.json` 或 `node_modules` 中的插件包。
- 一个扩展是一个独立版本化能力单元。它有后端时由 `comlino extension pack` 产出包含 `extension.yaml`、后端组件、贡献声明和资源的扩展制品；有前端时先在插件根执行 `pactor module build` 产出 `dist-module/`，再由构建脚本把前端模块暂存为制品内自包含目录 `dist/frontend/`：其中生成路径模式 `package.json`、按编译产物路径生成的 `pactor.module.json`，并复制 `dist-module/`，`extension.yaml.frontend.modules[].path` 声明 `./dist/frontend`。`pactor.module.json` 的源文件仍在插件根供 `pactor module build` 使用；暂存清单则把 `yamlRoot` 指向 `dist-module/dsl`、`sitemap` 指向 `sitemap.yaml`，有客户端产物时把 `clientEntry` 指向 `dist-module/client/index.js`，纯 DSL 模块省略 `clientEntry`，因为这些路径会被 Comlino `validate` 相对模块根检查，必须指向已存在的编译产物。Comlino schema 要求路径以 `./` 开头且后面有实际路径段，不能写 `./`；path 模块发现从 `dist/frontend/package.json` 读取 `./client` 和 `./styles.css` 导出，并按当前 Comlino 规则相对 `dist/frontend/dist-module/` 解析，因此暂存包的导出映射写成 `./client` → `./client/index.js`、`./styles.css` → `./client/index.css`（没有样式时不声明），模块清单读取 `dist/frontend/dist-module/manifest.json`。插件根 `package.json` 仍保留 Pactor 构建所需的 `./manifest`、`./client` 和实际存在的 `./styles.css` exports；`dist/frontend/` 是可清理、可重建的构建产物，不进入源码目录和 workspace 依赖。Comlino 要求前端模块构建期静态装配，因此前后端共同组成一个插件能力，安装、锁定、启用、停用和卸载按同一个扩展身份管理，不把前端单独当成宿主源码。
- 宿主通过扩展管理器的 `install → plan → apply` 安装制品并更新 lock，再重建 Portal 的浏览器 bundle；id/version 必须与同一扩展声明一致，任一不匹配都拒绝启用。扩展 ID、版本、依赖和资源都由制品声明，宿主运行时的扩展解析与装配只依据扩展配置、lock 和已安装制品，不通过 `pnpm-workspace.yaml`、静态 import 或源码路径引用扩展实现；`plugins/*` 进入 workspace 只用于本地开发、构建和打包，不代表宿主会直接加载源码。
- 扩展之间的依赖通过 `extension.yaml.dependencies.extensions` 和公开契约声明并随制品锁定；一个插件的完整能力包括它自己的契约、Cordis 后端、页面/组件和资源，不能把扩展实现拆散塞回基础产品的 `packages/`。
- 原型阶段扩展的 server 可以使用内存 Store 和 fixture，正式阶段改成调用自己的 `service` 或 `core` 公开服务；无论哪种实现都遵守 `src/contracts`。`prototype-api` 不代管扩展端点。
- 扩展的 client/server 不互相 import 内部代码，不 import `console` 或另一个扩展的实现。共享类型只经 `src/contracts` 的公开入口传递；扩展自有的 `service` 与公共 `@celerova/core` 是两种不同归属，不能把基础产品领域逻辑塞进扩展。
- 当前原型不创建 `migrations`；只有正式阶段扩展确实拥有持久化数据时才设计表、迁移和仓储。
- 测试用扩展可以放在主仓库 `tests/fixtures/` 作为一次性的构建夹具，也可由测试临时生成；它只验证插件安装和贡献能力，不属于产品扩展源码，不进入发布制品或 `packages/`。

### 5.9 `@celerova/core` 目录规范

`@celerova/core` 在当前原型阶段保留 `README.md` 与 `.gitkeep` 目录骨架，用于固定目标结构；不创建 `package.json`、`extension.yaml`、配置或可执行源码，因此它不是 workspace 包，也不进入构建与运行时。正式后端阶段启用时按 feature 补齐实现，并移除占位说明。

```text
packages/core/
├── extension.yaml
├── src/
│   ├── contributions.ts                # 有实体、迁移、消息时创建
│   ├── task/
│   │   ├── domain/
│   │   │   ├── entity/
│   │   │   ├── model/
│   │   │   └── policy/
│   │   ├── repository/
│   │   ├── service/
│   │   ├── component.ts
│   │   └── index.ts
│   ├── project/
│   ├── collaboration/
│   ├── agent/
│   └── index.ts
├── test/
└── package.json
```

- `core` 进入正式阶段后对外导出稳定业务服务契约和模型，端点适配层只能通过公开入口调用。
- 领域模型不使用 HTTP Request/VO；HTTP schema 仍归各契约包，服务接口也不继承或导入 HTTP 契约。
- 数据表、仓储实现和迁移等届时按真实需求单独设计，现在不预建目录。

## 6. 技术选型

| 领域 | 选择 | 约束 |
| --- | --- | --- |
| 工作区 | pnpm workspace、Node LTS、ESM | 根目录锁定 Node/pnpm 版本；提交 lockfile；包版本统一 catalog 或 workspace 协议；基础产品位于 `apps/`、`packages/`，有本地插件开发时根 workspace 可通过 `plugins/*` 纳入 `plugins/<name>/`，但插件仍保持独立版本、构建和安装生命周期 |
| 扩展分发 | Comlino Extension 制品 + Pactor Module | 功能扩展是独立插件工程和版本化能力单元，源码可在本地 `plugins/<name>/` 或外部仓库，但不是主仓库 `packages/` 下的基础产品包；后端制品由扩展管理器安装锁定，同 id/version 的前端模块由安装/构建流程提供给宿主并在插件启停时一并生效 |
| 语言 | TypeScript strict | 客户端、服务端、测试使用独立 tsconfig；禁止 `any` 和隐式跨层类型 |
| Web 宿主 | Vite + Comlino Web | 同一 Fastify 宿主承载 API、静态资源与开发中间件；不增加第二个监听端口；Comlino 的可选 peer `@fastify/middie` 仅作为 `apps/portal` 的 devDependency 用于开发中间件适配 |
| UI | React + Pactor UI/Blocks | 复杂交互和产品专属组件用 React；通用交互优先 Pactor 能力；不引入第二套基础组件库 |
| 页面与路由 | Pactor Sitemap/Runtime + 原生 React | 路由、菜单和页面守卫由宿主负责；有客户端入口时 `clientEntry` 显式指向 `src/clients/index.tsx`，不引入 React Router、Next Router 或自建路由表 |
| 样式 | 语义 CSS 变量 + 分层样式文件 | Portal `tokens.css` 提供全局变量；Console 样式分层放 `clients/shared/styles/*.css`，新增独立组件可选 CSS Modules；禁止散落魔法色值或第二套主题 |
| 图标 | `lucide-react` | 只从共享图标入口导出实际使用图标；不混用多套图标库 |
| 数据请求 | 宿主 `httpAdapter` + 类型化 API 客户端 | React 页面可使用 TanStack Query 管理服务端状态；组件不直接拼地址或处理认证细节 |
| 前端状态 | URL + Query cache + React 本地状态/Context | URL 表达导航、筛选、视图和可分享状态；不默认引入 Redux；只有明确的跨页面纯客户端状态才使用轻量 store |
| 契约 | TypeBox/JSON Schema + TypeScript 静态类型 | 基础产品契约在 `@celerova/contracts`，扩展契约在扩展 `src/contracts`；每个操作只定义一次，YAML 中的资源码由测试核对 |
| Mock 后端 | Comlino Extension + Cordis Component + `ApiRegistry` | 基础产品由 `prototype-api`、扩展由自己的 server 提供；使用真实 `/api/**` 路径和显式 `access`/`dataScope`，不用 MSW、独立 Express 或组件内假数据 |
| 测试 | Vitest + Testing Library + Playwright | 单元/契约测试、交互测试、端到端流程和关键页面视觉截图分别覆盖 |
| 质量工具 | ESLint flat config + Prettier + TypeScript | 规则包括图层边界、循环依赖、禁止深引用、命名、可访问性与未使用代码检查 |

版本不凭经验单独浮动：React、Pactor、Comlino、Vite 和 Cordis 由锁定版本矩阵统一，扩展通过 peer/宿主去重，不携带第二份运行时。当前选型不加入 Next.js、`eslint-config-next`、旧 Pactor Shell、Celerova 业务数据库驱动和 ORM；框架自身控制面所需的最小存储只按上一节边界处理。

## 7. 契约与 Mock Endpoint

### 7.1 契约先行

基础产品页面调用的 HTTP 接口契约位于 `@celerova/contracts`；功能扩展对外提供的 HTTP 接口契约位于该扩展的 `src/contracts` 并通过包公开入口导出。两者遵守同一规范，每个操作在所属契约范围内只有一份定义。`@celerova/contracts` 不是所有扩展接口的集中仓库，`console` 也不是契约所有者。

每份契约声明：

- 稳定的 endpoint 路径、HTTP 方法和 operationId。
- 请求 query/body、响应、分页、错误和状态枚举的 JSON Schema 与推导类型。
- 访问策略、必要的 `dataScope` 要求、页面和接口共享的资源码，以及稳定实体 ID 的语义类型。
- 需要跨页面共享的稳定标识，不包含 fixture、组件模型、数据库字段或 Cordis 服务对象。

页面路由是另一类契约：页面 ID、URL、访问策略和导航由 Pactor page/sitemap 资源声明；`resource-catalog.yaml` 只负责资源码展示，不放进 API 契约包。API 契约只描述页面发起的 HTTP 调用。

契约只描述调用边界，端点注册仍然属于具体的 server 扩展：

| 层 | 所在位置 | 负责内容 |
| --- | --- | --- |
| 基础产品接口定义 | `packages/contracts/src/<feature>/<action>-<feature>.contract.ts` | method、path、参数、请求/响应 schema、错误、operationId、访问策略和资源码 |
| 扩展公开接口定义 | `<extension-project>/src/contracts/<feature>/<action>-<feature>.contract.ts` | 扩展自己拥有的接口定义，不重复基础产品已有操作 |
| 原型基础产品实现 | `packages/prototype-api/src/<feature>/endpoint/<action>-<feature>.endpoint.ts` | 引用基础契约向 `ApiRegistry` 注册，调用内存 Store 并映射响应 |
| 原型扩展实现 | `<extension-project>/src/server/<feature>/endpoint/<action>-<feature>.endpoint.ts` | 引用本扩展契约注册，调用该扩展的内存 Store 并映射响应 |
| 正式基础产品实现 | 后续 `packages/console/src/server/<feature>/endpoint/<action>-<feature>.endpoint.ts` | 引用同一基础契约注册同一路径，调用 `core` 服务并映射响应 |
| 正式扩展实现 | `<extension-project>/src/server/<feature>/endpoint/<action>-<feature>.endpoint.ts` | 引用同一扩展契约，调用扩展服务或 `core` 公开服务 |
| 业务核心 | 后续 `@celerova/core` | 领域规则、服务与数据；不注册 HTTP 路由，也不依赖页面 DTO |

角色关系可以概括为：

- `console/client` 消费基础契约，不向基础契约提供 endpoint。
- `prototype-api` 在原型期实现基础契约；`console/server` 和需要后端的扩展 server 在正式阶段实现各自契约。
- 扩展 client 消费本扩展契约或所需基础契约；扩展 server 实现本扩展契约。`prototype-api` 不实现扩展契约。
- “`console` 和 `prototype` 都实现契约”准确说是：`console/server` 与 `prototype-api` 各自实现 `@celerova/contracts` 中的基础契约；`console/client` 只是消费者。

例如，以 `@celerova/contracts` 中的 `UpdateTaskContract` 为唯一来源：

```text
prototype-api 的 update-task.endpoint.ts
  → 确认 contract 中的 PATCH /api/v1/tasks/:id 与 schema
  → 校验并更新内存 Store

console 正式 server 的 update-task.endpoint.ts
  → 确认同一 contract 与 schema
  → 调用 core 的 updateTask 服务
  → 映射为 contract 约定的响应
```

两边都不重新写一份路径、HTTP 方法或请求/响应结构，只绑定同一个契约并替换 handler。页面端观察到的接口不变；区别只在服务端由内存 Store 换成 `core` 与真实持久化。浏览器组件可以使用契约类型，但页面若需要不同呈现，应在自己的 feature 中定义 view model，不能把临时 UI 字段塞入 API 契约。

这里的“实现”不是面向对象里的继承。契约包不提供 endpoint 基类或业务实现基类；它提供稳定的描述值、静态类型和运行时 schema。端点适配器引用同一契约并提供一个 handler，可以共用 `bind(contract, handler)` 一类的通用注册函数，但原型 handler 与正式 handler 不是子类关系。两者使用相同契约测试，确保方法、路径、访问声明、请求/响应和错误符合约定；`core` 服务只实现业务能力，不继承或导入 HTTP 契约。

### 7.2 Mock 后端行为

- 基础产品由 `prototype-api`、功能扩展由其自己的 server 通过 Cordis Component 注册端点；一个端点文件只注册一个路由，并沿用 Comlino 的认证、资源授权、schema、数据域和错误边界。审计只保留框架可观察的调用位置，不设计生产审计。
- 第 2.3 节列出的每个页面和页内结构都必须有完整 Mock 数据覆盖：每个读取数据的面板、页签、统计、弹窗和卡片都有对应契约与 Mock 端点，每个写交互都有对应 Mock 命令。初始 seed 要能直接呈现完整页面；不能因为暂时没有后端就删掉面板，也不能在组件里用写死数组代替端点。
- 端点显式声明 `public`、`authenticated` 或 `resource` 访问策略和所需的 `dataScope`，不能通过 `skipAuth`/`skipPermission` 绕过；tenant/workspace/project 范围以服务端权威会话为准，URL query 不能充当数据域选择器。
- 假数据按 feature 放在 `mock/<entity>.fixture.ts`，从不可变的 `shared/mock/seed.generated.ts` 快照中克隆本 feature 的数据切片，由 `shared/prototype-state.ts` 汇总为一个 `PrototypeStore` 实例，每个应用实例独立持有。数据只在进程生命周期内变化，重启即恢复固定 seed。
- Mock 端点不仅是只读列表。新增、修改、移动、排序、筛选、分页、评论等用户可操作路径必须更新同一个内存 Store，后续 HTTP 请求能看到结果，保证页面交互连续。
- 排序、筛选和分页在 Mock Store/端点内实现，页面不拉取全部数据后自行伪装服务端能力。
- 空列表、冲突、校验失败和依赖能力未启用等业务场景由确定性数据或请求参数触发；无权限和不存在由真实 Guard、资源检查或数据域检查触发，不能用响应字段冒充授权结果。
- Mock 数据可以模拟延迟和失败，但默认值必须稳定、可重复，视觉截图不依赖随机数或当前时间。
- 原型中的登录、当前用户、角色与数据域若进入演示范围，使用 Comlino 身份/会话/权限端口的内存实现和固定测试主体；组件不能读取“演示角色”绕过授权。浏览器请求仍经过宿主 Guard 和服务端端点检查。

### 7.3 不保留 Mock 分支

- React 页面不直接调用 `fetch`，统一通过 feature API（`clients/shared/api/contract-path.ts` 与 `console-api.ts`）把契约描述符交给宿主注入的 `HttpAdapter`；浏览器唯一的 `fetch` 位于 `apps/portal/src/web/host/http-adapter.ts`。DSL 页面使用原生 `dataSources`，仍经过宿主 HTTP 层请求同一 `/api/v1/**` 契约路径。
- 禁止 `if (isMock)`、`import fixture from prototype-api`、组件内待办假数组和按 `NODE_ENV` 切换数据实现。
- 原型后端只通过 Portal 启用的扩展进入服务端。关闭或替换基础产品提供者、升级某个扩展的 server，都属于部署装配变化，不是页面代码变化。
- 当前不实现另一个“真实数据提供器”；以后真实实现上线时遵守同一契约，不保留双实现分支。

## 8. API 与页面标准

### 8.1 文件与命名

- feature 目录和实现文件使用单数 kebab-case；`clients/`、`pages/`、`contracts/`、`server/`、`shared/` 等固定顶层归属是明确约定的复数列。React 组件使用 PascalCase；类型、schema、query key 和常量使用与其含义一致的稳定命名。
- 一个实现文件一个主导出，文件名称匹配主导出转换后的 kebab-case。`index.ts`/`index.tsx` 只做聚合 re-export，不写逻辑。一个组件一个文件，一个端点一个文件。
- 请求/响应 schema 只存在于所属契约包，不在服务端或客户端复制。正式 endpoint 需要独立响应 VO 和非平凡映射时，按 feature 分放 `domain/vo/` 与 `mapper/`；原型数据分放 `mock/<entity>.fixture.ts` 和 `mock/<entity>.store.ts`。
- 业务代码按 feature 归属，不在包内建立全局 `components/`、`services/`、`utils.ts`、`helpers.ts` 或 `common.ts` 大杂项目录。
- 只有至少两个 feature 使用且语义相同的 UI、请求或格式化能力才进入 `shared/`。
- 不在源码中保留注释掉的实现、废弃页面、空接口、占位路由和只被自己使用的导出。

### 8.2 React 与 DSL

- 工作台、项目工作区、任务视图、任务详情、里程碑、消息、成员和配置中心等现有复杂页面以原生 React 为主线，把现有页面布局、栏位关系、组件区域、页签、弹窗、菜单和交互迁入 `src/clients`；不能为了少写代码降级为静态页面或删减页内结构。
- 标准列表、详情、设置、说明和以 GET/提交动作为主的页面可以直接使用 Pactor YAML/DSL。
- “不用 DSL”指不用 YAML 编写业务页面内容；`extension.yaml`、`pactor.module.json`、`sitemap.yaml` 和权限元数据是宿主装载与导航所需的声明式配置，不在省略范围内。
- React 页面在需要独立导航、直接 URL 或页面级授权时，使用一个最小的 Pactor 页面入口承载；内部标签页、弹窗和视图不再创建页面资源。
- 页面结构以第 2.3 节为准；缺少数据的面板先补 Mock 端点和内存 Store，不能删除面板、改成空组件或把数据直接写在页面中。
- 同一界面只维护一个实现来源，不在 YAML 和 React 中各写一份。页面 ID、路由、标题、资源码和数据域必须与宿主装配一致。
- Pactor 页面显式声明 `public` 或 `resource`；缺省为私有/需登录，当前不支持显式页面 `authenticated`。React 页面同样通过最小页面入口声明访问策略。
- 导航只在 Portal 的应用级 `sitemap.yaml` 声明；模块 sitemap 只声明自己的页面路由，其中菜单字段不生效。菜单显隐不是授权，页面和每个端点独立拒绝。

### 8.3 客户端组织

原生 React 按 feature 组织，统一放在 Pactor 模块的 `src/clients/`，并由 `clientEntry` 显式接入：

```text
src/clients/<feature>/
├── components/                         # 组件一文件一个
├── models/                             # 按需：页面 view model 与本地 props
├── hooks/                              # 按需：只封装该 feature 的行为
├── api/                                # 按需：feature 专属契约绑定
└── <feature>.messages.ts               # 按需：文案
```

- 组件通过 feature API 获取服务端数据，不直接依赖 QueryClient、fixture 或服务端实现。
- 共享请求绑定与分层样式分别放在 `src/clients/shared/api` 与 `src/clients/shared/styles`；新增独立组件需要隔离样式时可使用 CSS Modules。
- 服务端状态使用 Query 的 loading/error/refetch/mutation 语义；纯 UI 状态留在所属组件。需要跨路由保留的筛选和分页写入 URL。
- 每个交互覆盖提交中、成功、失败、重复提交、取消或离开页面的处理；原型不要求真实业务复杂规则，但不能省略会影响交互判断的状态。
- 客户端本地 props 和 view model 可以在 feature 内声明；跨前后端的稳定请求/响应只从 `contracts` 引用。
- 客户端不 import `console/server`、`prototype-api`、任何扩展 server、Node、ORM、Cordis 服务或数据库源码；接入基础页面插槽时只使用 `@celerova/console` 公开的贡献入口。

### 8.4 视觉与可访问性

- `tokens.css` 从现有 `.impeccable/design.json` 迁移颜色、字号、间距、圆角、阴影、层级和明暗语义；组件使用语义变量，不写组件私有色板。
- Pactor/Comlino 基础组件与产品自定义组件共享同一套 token；不覆盖 Pactor 皮肤机制，不复制第二套主题系统。
- 页面按现有产品基线保持信息层级、密度、导航位置、主要操作、空态和错误反馈。宿主样式差异作为明确差异记录，不夹带视觉重设计。
- 键盘操作、焦点可见、弹窗焦点管理、表单标签、禁用态和对比度进入组件完成标准。

## 9. 扩展装配与贡献规范

扩展是长期插件机制，不从原型阶段移除，也不是主仓库 `packages/` 下的内置模块。扩展工程目录按第 5.8 节的标准组织，本地源码可位于 `plugins/<name>/`，也可以来自外部独立仓库；安装后的制品进入宿主 `extensions/`，主工程只提供扩展协议、加载装配和必要的基础贡献点。

- **只有后端**：需要 `extension.yaml`、`package.json` 和 `src/server/`；对外提供 API 时增加 `src/contracts/`，声明资源时增加 `resource-catalog.yaml` 和对应消息。不创建 `pactor.module.json`、`src/clients/` 或 `src/pages/`。
- **只有前端**：需要 `extension.yaml`、`package.json`、`pactor.module.json` 和 `src/pages/sitemap.yaml`；原生 React 或自定义组件/动作才创建 `src/clients/`，纯 DSL 页面可以没有客户端 bundle。有真实页面时增加页面入口；调用其他扩展或基础接口时依赖其公开契约。
- **全栈扩展**：同时具备后端 `src/server/` 和 Pactor 前端；对外提供 API 时增加 `src/contracts/`，有 React/自定义前端时增加 `src/clients/`。前后端只通过公开契约协作，不允许 client 直接 import server 内部，页面的数据源和动作只调用契约定义的端点。
- 一个插件的后端组件、公开契约、前端模块、页面和资源由同一扩展工程、同一扩展 id/version 统一交付和锁定。Comlino 可以按当前机制分别构建后端制品和 Pactor 前端模块，但宿主把它们识别为一个可安装、启用、升级、停用和卸载的能力单元，不能只取页面而丢掉配套后端/契约，也不能把它的实现复制进 `packages/`。
- 扩展拥有自己的页面时，页面 ID、路由、资源码、数据域和文案由该扩展声明；模块 `sitemap.yaml` 声明页面路由，Portal 的应用级 `sitemap.yaml` 用全局 `pageId` 增加导航项。接入只改扩展配置、Portal 的声明式导航配置和框架生成的 lock，不改 Portal 的 TypeScript/React 应用实现，也不改 `console/src/**` 或 `core/src/**`。
- 扩展只增强基础页面时，通过公开的 React 插槽/动作契约或 Pactor 组件/动作贡献，不 import `console` 组件内部，也不要求为一个局部贡献新增导航项。
- 扩展路由、页面、资源和端点使用自己的命名空间；跨扩展能力通过公开契约和显式依赖访问，不直接读对方表、Store 或实现。
- 当前原型中的扩展后端使用内存 Store 实现自己的契约；正式阶段才在扩展内增加持久化服务和迁移。`prototype-api` 是基础产品的原型提供者，不是功能扩展的公共后端。
- 扩展通过 Comlino 的 `validate → pack → install → plan → apply` 生命周期进入宿主，`apply` 不执行迁移、激活或重启。包含前端的插件先执行 `pactor module build`，再把模块清单、客户端产物、路径模式 `package.json` 和指向编译产物路径的暂存 `pactor.module.json` 组装进 `dist/frontend/`，并在同一扩展制品中以 `frontend.modules[].path: ./dist/frontend` 携带该目录；宿主只从 `extensions/` 的已安装制品解析该路径，不把插件加入 Portal 的 `package.json` 或 `node_modules`。前端贡献随宿主构建期装配，不支持运行时下载远程 JavaScript；安装或升级包含前端模块的插件后重新构建 Portal。停用或卸载插件后，其页面路由、资源声明、端点和前端贡献一起失效或移除。
- `config/extensions.portal.yaml` 只列当前启用的基础产品模块和已安装的插件，lock 由框架生成。基础产品模块不得依赖具体功能扩展；本地插件位于 `plugins/<name>/` 时可由根 `pnpm-workspace.yaml` 的 `plugins/*` 发现，用于开发、测试和打包，但宿主是否加载只由扩展配置、lock 与已安装制品决定。未安装的扩展不进入运行时，也不产生主工程导出或配置。

## 10. 脚手架脚本与检查

根脚本保持语义清晰，可由 pnpm workspace 编排：

| 命令 | 作用 |
| --- | --- |
| `pnpm dev` | 启动 Comlino 开发宿主、Portal、已安装并启用的前端模块、`prototype-api` 和插件原型 server |
| `pnpm build` | 构建基础模块与 Portal 静态产物，按扩展配置装配已安装的 Pactor 模块，并校验最终 manifest 与 lock |
| `pnpm typecheck` | 检查 contracts、客户端、服务端与测试类型 |
| `pnpm lint` | 检查语法、风格、依赖边界、深引用、循环依赖和死代码 |
| `pnpm test` | 运行单元、端点契约和 React 组件测试 |
| `pnpm test:e2e` | 用 Playwright 验证关键页面与交互流程 |
| `pnpm test:visual` | 在固定数据、视口和主题下生成/比对关键页面截图 |
| `pnpm check` | 组合 manifest、契约、类型、规范和依赖边界门禁 |

脚本禁止通过 `postinstall` 建库、生成业务数据或修改应用源码。Mock 数据在服务启动时由确定性 seed 创建；需要恢复初始状态时重启开发服务。

Agent 在真实浏览器中的端到端验收还必须按仓库 `AGENTS.md` 使用用户指定的 `ego-browser` 技能，启动 `pnpm dev` 后逐页检查页面、交互和 `/api/v1/**` 网络请求，并在结束时卸载浏览器空间。Playwright 命令继续作为自动化回归门禁。

## 11. 完成标准

### 11.1 脚手架

- 根工作区的基础产品部分只含 Portal、contracts、console、prototype-api，以及正式阶段才实现、当前仅 README/.gitkeep 占位的 core；功能扩展源码不进入 `packages/`，本地插件源码根 `plugins/` 当前仅含 README.md，需要时可在 `plugins/<name>/` 创建并通过 `plugins/*` 纳入 workspace 独立开发，但不是基础产品依赖。宿主 `extensions/` 只保存扩展管理器安装的不可变制品并加入 gitignore；生产构建中无 Next 依赖和旧目录引用。
- `pnpm dev` 一条命令可启动完整原型；浏览器请求进入真实 `/api/**` 路径并由 Cordis 扩展响应。
- `pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm check`、`pnpm test:e2e`、`pnpm test:visual` 及插件生命周期测试可运行，模块 manifest、导出和 target 均通过校验。
- 页面与组件没有 fixture、Mock 开关或服务端源码引用；依赖和扩展边界由自动检查保证。

### 11.2 产品原型

- 第 2.3 节的全部现有页面、路由、页内视图、三栏工作台、详情页、弹窗、抽屉、页签和关键交互都在新 Portal 中可访问、可操作、可截图，不能用少量代表性页面替代完整页面结构预览。
- 所有页面端业务数据都来自 Mock 数据链路：浏览器实际请求 `/api/**`，由契约、Mock endpoint 和进程内 Store 返回；页面组件、客户端 bundle 和静态资源中不存在业务假数组或直接 fixture 引用。
- 列表、表单、看板拖拽、任务状态、详情编辑、评论、里程碑关联、消息已读/稍后处理、配置保存等操作会调用 Mock 写端点并更新内存状态；刷新仍能读到当前进程的更新结果。
- 加载、空、错误、无权限、校验失败、冲突、禁用和不存在状态均通过真实端点或页面入口演示。
- 键盘操作、焦点、弹窗、表单标签、禁用态和明暗主题满足组件规范。
- 每个现有页面在固定端口、视口、数据与主题下都可重复截图对比；端到端用例覆盖全部一级页面、详情深链和主要用户路径。

### 11.3 扩展能力

- `console` 的页面/客户端通过 Pactor 模块构建并装配，`prototype-api` 通过 Cordis Component 注册端点。
- 自动化测试至少用一个独立测试夹具扩展证明：它可以独立打包为插件制品，提供公开契约、Cordis 后端组件、端点和自己的原生 React 页面（需要 DSL 时同样可装配）；安装并启用后宿主可发现，停用或卸载后页面、菜单和贡献消失，基础 Portal 不受影响。
- 扩展源码、契约、页面、后端和资源都在独立插件工程中，本地可位于 `plugins/<name>/` 或外部仓库；项目产物通过 Comlino 安装到 `extensions/`，不进入 `packages/`。带前端的插件把 `pactor module build` 输出组装到制品内的 `dist/frontend/`，以合法的 `frontend.modules[].path: ./dist/frontend` 自包含交付，不依赖宿主 `node_modules`。`pnpm-workspace.yaml` 可以包含 `plugins/*` 供本地开发，但不会使基础产品依赖插件，也不替代 Comlino 的安装和 lock；运行与发布不直接使用 workspace 源码。启用或新增带页面的插件只更新 `config/extensions.portal.yaml`、Portal 应用级 `sitemap.yaml` 的导航配置和框架 lock，不修改 Portal 的 TypeScript/React 应用实现、`console/src/**`、`core/src/**` 或其他扩展的实现。跨扩展调用只经过公开契约。

## 12. 实施顺序

所有步骤直接落到上述目标结构，不先搭临时框架。

1. **建立工作区和门禁**：初始化基础产品 pnpm workspace、Node/TypeScript、Portal、contracts、console、prototype-api、扩展管理配置和根脚本；在 `pnpm-workspace.yaml` 中预留可选的 `plugins/*` 本地插件工作区规则，创建 `plugins/README.md` 作为本地插件源码根说明但不放示例插件；同时创建 `packages/core`、`packages/console/src/server` 等目标骨架的 README/.gitkeep 占位。配置 `extensionsRoot` 指向根目录 `extensions/`，由安装器按需创建并忽略其中的制品。
2. **盘点并建立现有页面结构基线**：对照现有工程的路由、页面、组件树和交互入口，逐项锁定第 2.3 节页面清单及每个页面的布局、栏位、页签、弹窗和深链；迁移设计 token、全局布局、导航、Pactor 宿主和共享 React 基础组件，先保证现有页面结构能在新 Portal 中逐一打开预览。
3. **贯通 Mock 数据链路**：先打通一个 `页面 → feature API → 契约 → /api/** → Mock endpoint → 内存 Store` 纵向链路，验证宿主 Adapter、认证/资源/数据域和扩展装配；随后按页面清单为全部数据域建立确定性的 fixture、Store 与读写端点，严禁页面内写死业务数据。
4. **承接现有页面与交互**：把现有工作台、项目、任务视图、任务详情、里程碑、消息、成员、设置和主题页的组件结构与交互迁入 `@celerova/console`，逐页接入 Mock API；补齐创建、编辑、拖拽、筛选、分页、评论等写操作和 loading/empty/error/permission 状态。
5. **补齐原型验收**：逐路由确认现有页面结构无遗漏，检查浏览器网络请求全部命中 `/api/**`、页面无 fixture 引用，再完成端到端测试、视觉截图、可访问性检查和扩展启停夹具。

后续真实后端以各自对应的同一份契约实现端点，并替换 `prototype-api` 及扩展的内存 server；届时再单独设计领域服务、持久化、事务、迁移和生产部署。当前只保留目录骨架与占位说明，不预置可运行包、假接口或混合实现。
