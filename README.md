# Celerova · AI Agent 任务协作平台

Celerova 是一个面向「人 + AI Agent（Bot）」协同工作的轻量任务管理平台。以任务为核心业务事实，以人为决策与审核主体，支持工作空间、项目多视图、里程碑、状态方案、字段字典、过滤标签、消息中心、交付审核、Agent 运行管理以及嵌入业务范围的 AI 对话与计划预览。

## 技术栈

- **运行时与框架**：Next.js `16.5.3`（App Router）、React `19.3.1`、Node.js（建议 ≥ 20.9，开发与脚本验证使用 Node 22）
- **UI 与模块体系**：
  - Pactor 正式版 **`1.82.0`**：`pactor-app`、`@pactor-app/*`（ui / blocks / chat / runtime / core / shell / module-pack 等）
  - Pactor Pro 正式版 **`0.3.0`**：`@pactor-pro/components`、`@pactor-pro/blocks`、`@pactor-pro/i18n`、`@pactor-pro/license`
  - 业务 UI 模块包 `task-app`（通过 `@pactor-app/module-pack` 打包为 Pactor 模块，挂载到宿主壳工程 `innospots-web-shell`）
- **存储与数据**：本地 `.json` 文件持久化（按表拆分存储，写入时通过 Node 内置 `node:sqlite` 内存引擎执行 SQL 与事务），乐观锁 `version`、状态机守卫，无原生 C++ 数据库依赖
- **工程工具**：pnpm `10.27.0` workspace、TypeScript 5、Vitest `3.2`、Tailwind CSS `4`

## 快速开始

### 1. 环境准备与依赖安装

项目依赖来自 Pactor 私有 npm registry（`.npmrc` 已配置仓库地址），请确保本机配置了对应的访问令牌（环境变量或用户级 `~/.npmrc` 中的 `_authToken`）。

推荐使用 `pnpm`（可通过 `corepack enable` 启用 `package.json` 中声明的 `pnpm@10.27.0`）：

```bash
pnpm install
```

**首次安装自动初始化演示数据**：根包已配置 `postinstall`，首次安装完成后会自动离线初始化演示数据库（无需预先启动服务），生成约 7 个活跃项目、155 条任务以及标签、成员、里程碑、运行记录、审核单、评论、过滤标签和通知等数据。

- **只在空库时执行**：数据库中已有未归档任务时自动跳过，不会重复造数或覆盖已有数据。
- **安装容错**：造数失败只打印警告、不影响依赖安装结果。
- **跳过自动初始化**：`CI` 环境或设置 `SKIP_DEMO_SEED=1` 时自动跳过；可用 `FORCE_DEMO_SEED=1` 强制开启。

> 若私有 registry 同名版本重发导致 `ERR_PNPM_TARBALL_INTEGRITY` 校验错误，先执行 `pnpm store prune` 清除本地元数据缓存，再重新 `pnpm install`。

### 2. 登录账号

| 账号 | 密码 | 说明 |
|---|---|---|
| `admin` | `admin123` | 内置演示管理员账号（会话 Cookie 鉴权） |

### 3. 启动应用

完整产品由宿主壳工程 `apps/web-shell` 承载，页面通过模块装配生成。推荐按以下流程构建并启动（以 3000 端口为例）：

```bash
# 1) 构建业务模块包 task-app
pnpm --filter task-app build:module

# 2) 装配并校验模块 + 构建宿主生产包（自动执行 assemble:modules / validate:modules / next build）
pnpm --filter innospots-web-shell build

# 3) 启动生产服务到 3000 端口
cd apps/web-shell && pnpm exec next start -p 3000
```

访问 <http://localhost:3000>（根路径 `/` 默认重定向到 `/workspace`）。

开发模式（热更新）：

```bash
pnpm --filter task-app build:module
cd apps/web-shell
pnpm assemble:modules
pnpm exec next dev -p 3000
# 或直接使用包内脚本：pnpm dev（默认端口 9020）
```

> 说明：仓库根目录的 `pnpm dev` / `pnpm build` 指向根目录下遗留的脚手架页面（`src/app`），完整业务界面请使用 `apps/web-shell` 宿主启动。模块代码改动后需重新执行 `pnpm --filter task-app build:module` 和宿主构建/装配再重启服务。

## 页面路由一览

| 路由 | 页面说明 |
|---|---|
| `/login` | 登录页（演示账号登录） |
| `/workspace` | 工作台：范围概览、项目卡片、多列任务列表、AI 对话（可开关、可记忆展开状态） |
| `/projects` | 项目：项目详情弹层、列表 / 泳道 / 甘特 / 日历多视图切换、优先级/标签/负责人筛选、右侧 AI 对话 |
| `/milestones` | 里程碑：DataTable 列表、抽屉查看与编辑、关联任务与达成确认 |
| `/messages` | 消息中心：未读/已读、稍后处理、订阅偏好设置 |
| `/members` | 成员：人员与 Bot 成员列表、Agent 配置与运行状态 |
| `/tasks/board` | 任务视图：泳道看板、多维筛选、过滤标签与固定导航（支持保存当前筛选并固定） |
| `/tasks/settings` | 设置：任务属性字典、标签字典、状态方案设计器、字段权限矩阵 |
| `/tasks/detail?taskId=...` | 任务详情：三栏固定布局，状态流转、属性、目标与交付、审核、协作评论、运行记录、关系与活动 |
| `/settings/themes` | 主题设置（隐藏菜单入口） |
| `/profile` | 用户设置 |

## AI 对话与计划预览

工作空间右侧对话栏与项目页 AI 面板共用同一个组件 `PlanChatPanel`：

- 基于 `@pactor-app/chat` 子组件（`Composer`、`MessageBubble` 等）拼装，消息区独立滚动、输入框固定在面板最底部。
- `/api/v1/workspace/plan-preview` 支持 SSE 流式返回思考过程（`thinking.delta`）、工具轨迹（`tool.start` / `tool.result`）与 Markdown 正文分片，确认计划前不写入任务表；确认卡片内联展示在助手消息中，可直接编辑标题并点击「确认」创建任务。
- 支持模型策略切换（标准拆解 / 深度推演）、`@` 引用项目或任务上下文、停止生成（显示「已停止」并保留已生成内容）、复制与重新生成。
- 支持多会话：对话头部提供历史会话下拉框与「新会话」按钮，首条消息自动命名会话标题。
- 对话历史按项目/范围隔离关联，AI 面板展开状态与对话内容持久化到 `localStorage`，切换页面或刷新后自动恢复。
- 当前未配置外部大模型 Key，计划内容由本地规则引擎生成（回复中明确标注「本地规则演示」）。

## 数据、环境变量与演示脚本

### JSON 文件数据存储

- 默认数据目录：`.data/tasks-json/`（`.data/` 已被 gitignore 忽略），每张表对应一个独立的 `<表名>.json` 文件（内容为该表所有行组成的 JSON 数组，可直接查看或手工编辑）。
- 运行时使用 Node.js 内置的 `node:sqlite` 在内存中执行原有 SQL、版本化迁移（`src/modules/store/migrations.ts`）与事务，提交后把变更表原子写回对应 `.json` 文件；服务启动时从 `.json` 文件恢复全部数据，磁盘上不会生成新的 SQLite 数据库文件。手工修改某个 `<表名>.json` 后重启服务即生效。
- **旧 SQLite 数据自动迁移**：首次启动时若 JSON 目录为空但存在旧的 `.data/tasks.sqlite`（或 `TASK_DB_PATH` 指向的 `.sqlite` 文件），会自动把旧库数据导入并按最新版本迁移，随后写出全部 `.json` 文件；旧 `.sqlite` 文件本身保留不删，仅作备份。
- 已移除 `better-sqlite3` 原生依赖。由于文件系统落盘依赖 Node `fs`，本存储方式适用于本地开发、Docker / VPS / 挂持久卷的容器部署；若部署到 Cloudflare Workers 等无持久本地文件系统的平台，需要把读写入口替换为 KV / R2 / D1 等云端存储绑定。
- 状态迁移守卫、审核限制、工作空间/项目权限与乐观锁版本校验均在服务端命令层与查询层强制执行。设置页中的「字段权限矩阵」目前为本地配置组件（只输出权限矩阵草稿，尚未接入后端字段级拦截）。

### 常用环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TASK_JSON_DIR` | `<TASK_DB_PATH 去掉 .sqlite 后缀>-json`（默认 `.data/tasks-json`） | 指定 JSON 数据目录（优先级最高） |
| `TASK_DB_PATH` | `<根目录>/.data/tasks.sqlite` | 指定存储基准路径（用于推导 JSON 目录、查找待导入的旧 `.sqlite` 文件；设为 `:memory:` 且不设 `TASK_JSON_DIR` 时纯内存运行） |
| `SKIP_DEMO_SEED` | 未设置 | 设为 `1` 时跳过 `postinstall` 首次造数 |
| `FORCE_DEMO_SEED` | 未设置 | 设为 `1` 时强制安装造数（忽略 CI / 非空库守卫） |
| `PACTOR_PRO_KEY` | 未设置 | Pactor Pro 商业授权 Key（未配置时仅打印未授权警告，组件仍可正常渲染；正式部署建议配置有效 Key） |
| `PACTOR_LOCAL_SOURCE` | 未设置 | 设为 `1` 时测试/脚本才允许将 Pactor 别名指回本地 `../pactor` 源码仓（默认关闭） |

### 造数与备份脚本

| 命令 | 说明 |
|---|---|
| `pnpm install`（postinstall） | 首次安装自动离线初始化演示数据（无 JSON 数据且无旧 `.sqlite` 文件时执行） |
| `pnpm seed:init` | 手动离线初始化演示数据（无需启动服务；非空库自动跳过） |
| `pnpm seed:init -- --force` | 强制追加一批演示数据（非空库也执行） |
| `pnpm seed:demo` | 等价于强制离线造数（内部转调 `init-demo-data.mjs --force`，在进程内通过 HTTP 接口 + 同一内存库写入） |

可选参数：`SEED_USERNAME` / `SEED_PASSWORD`、`TASK_DB_PATH` / `TASK_JSON_DIR`。造数运行前会在数据目录同级生成 `<目录名>-backup-before-seed-<时间戳>` 完整 JSON 目录备份（首次空数据初始化产生的临时备份会自动清理）。

## 仓库结构

```text
.
├── apps/
│   └── web-shell/                 # 宿主壳工程（innospots-web-shell）：路由装配、登录鉴权、API 路由、JSON 数据存储桥接
│       └── src/shell/             # 壳层 sitemap、YAML 页面与布局（工作台、项目、里程碑、消息、成员、详情、登录）
├── packages/
│   ├── task-core/                 # 纯领域层：查询 AST、状态迁移守卫、进度汇总口径、视图/表格适配器（无框架副作用）
│   └── task-app/                  # 业务 UI 模块包（Pactor module）：业务视图组件、模块入口、YAML 页面与单测
├── presets/                       # 预设任务类型与状态方案 JSON（版本化校验后进入数据库）
├── scripts/
│   ├── init-demo-data.mjs          # 首次安装离线初始化脚本（postinstall / seed:init）
│   ├── seed-demo-data.mjs          # 全套演示造数脚本（在线模式被复用）
│   └── local-package-aliases.mjs   # 测试/脚本依赖解析别名（默认指向正式安装包）
├── src/
│   ├── app/api/                   # 根级 API 路由镜像（测试与脚本引用）
│   └── modules/                   # 后端核心：JsonDatabase（node:sqlite 内存执行 + JSON 文件持久化）、迁移、领域服务、权限/鉴权、HTTP handler 工厂
├── tests/                         # 后端接口、迁移、领域服务与集成测试（Vitest）
├── docs/                          # 产品方案 v1.1 原文与分析、组件抽取方案
├── DESIGN.md / PRODUCT.md         # 视觉设计规范与产品上下文（Impeccable）
└── pnpm-workspace.yaml
```

## 开发与测试常用命令

```bash
# 全量测试（Vitest，Node 环境跑后端，jsdom 跑前端组件）
pnpm test

# 类型检查（根目录后端 + task-app 模块分别检查）
pnpm typecheck
cd packages/task-app && pnpm exec tsc --noEmit -p tsconfig.json

# 代码检查
pnpm lint

# 单独构建/校验模块与壳装配
pnpm --filter task-app build:module
pnpm --filter innospots-web-shell assemble:modules
pnpm --filter innospots-web-shell validate:modules

# 生产构建
pnpm --filter innospots-web-shell build
```

## 架构与实现约定

- **状态分离**：Task 业务状态（按任务类型绑定状态方案 `StatusScheme`）、Run 执行状态、反馈交互状态与交付审核（`Review`）状态严格分离；存在待审审核单时不允许绕过审核直接完成任务。
- **状态迁移守卫**：状态方案定义 `defaultStatus`、状态类别（`todo / active / waiting / review / blocked / done / canceled`）、合法迁移、必填字段、前置条件（AST）与确认文案；迁移在数据库事务内校验 `version` 乐观锁并写入活动与 outbox 记录。
- **UI 组件规范**：界面基础组件优先使用 Pactor UI / Pactor Pro（表格使用 `DataTable`，消息提示统一使用声明式 `Message`，删除确认使用 `Popconfirm`，详情抽屉/弹层使用 `Drawer` / `Dialog`），图标取自 Pactor `Icon` 白名单。
- **权限与审计**：写操作校验工作空间/项目成员身份与命令权限；列表、聚合与导航按可见范围在服务端过滤，不提供前端伪隔离。

## 相关文档

- 产品方案原文：`docs/AI-Agent-Task-Platform-Product-Design-v1.1.docx`
- 产品方案分析：`docs/AI-Agent-Task-Platform-Product-Design-v1.1-Analysis.md`
- 组件抽取方案：`docs/AI-Agent-Task-Platform-Component-Extraction-Plan.md`
- 设计与产品上下文：`DESIGN.md`、`PRODUCT.md`
- 许可证：`LICENSE`

## 部署到 Cloudflare Workers（方案 A：KV 快照存储）

当前已部署演示实例（默认 Cloudflare 账号 `ec6d7bd31c33aacb70905c2f179be1dd`）：

- **线上地址**：<https://celerova-task-platform.flyingseagull2024.workers.dev>
- 登录账号：`admin / admin123`

### 云端运行架构

- 通过 [`@opennextjs/cloudflare`](https://opennext.js.org/cloudflare) 部署到 **Cloudflare Workers**（非 Pages），使用 Node 兼容模式与 Workers Static Assets。
- **SQL 引擎**：Workers 不支持 `node:sqlite`（仅为 stub）也不允许运行时从字节编译 WASM，因此云端入口 `apps/web-shell/worker.ts` 直接引入 `sql.js` 的 **WASM 浏览器版**（`sql-wasm-browser.js` + Wrangler 预编译 `CompiledWasm` 模块），通过 `worker.ts` 注入的初始化函数在首次访问数据库时完成初始化（避免占用启动 CPU 预算）。本地开发/测试仍使用 `node:sqlite`。
- **KV 持久化**：数据在云端以 **二进制 SQLite 快照**存放在 KV 键 `celerova:dataset:sqlite`，版本指针存放在 `celerova:dataset:version`。`withKvRoute` 包装了 `apps/web-shell/src/app/api/**/route.ts` 的所有导出方法：请求开始时按版本号同步内存数据库（isolate 内缓存，版本不变则直接复用），处理完成后如有写入则把快照写回 KV。Pactor 壳所需的 `.generated/pactor/*` JSON/YAML 由构建期脚本生成进虚拟 `fs` 垫片（`src/cloudflare/fs-shim.ts`，通过 `wrangler.jsonc` 的 `alias` 注入）。
- **本地文件存储与云端互不影响**：本地 `pnpm dev` / `next start` 继续使用 `.data/tasks-json/*.json`；云端写入落在 Cloudflare KV 中。
- 相关配置：`apps/web-shell/wrangler.jsonc`（含 KV 命名空间 `TASK_KV` 与增量缓存 `NEXT_INC_CACHE_KV` 绑定）、`apps/web-shell/open-next.config.ts`（KV 增量缓存适配器）。

### 部署与预览命令

在 `apps/web-shell` 目录下执行（需已 `wrangler login`，且 `wrangler.jsonc` 中的 `account_id` 指向目标账号）：

```bash
cd apps/web-shell
pnpm build:opennext   # assemble + validate + 生成虚拟 fs 数据 + next build + OpenNext 打包
pnpm preview:cf       # 本地 workerd 预览（本地 KV 模拟，不污染线上数据）
pnpm deploy:cf        # 构建并部署到 Cloudflare（脚本内已含 account_id）
```

注意：若 Cloudflare 账号下有多个 Account，非交互执行需确保 `wrangler.jsonc` 的 `account_id`（或环境变量 `CLOUDFLARE_ACCOUNT_ID`）明确指定目标账号。首次使用全新 KV 命名空间时，代码会在空 KV 下自动建表并写入基础预设数据；如需预导入本机数据，可先生成 JSON 数据集并运行一次请求触发二进制快照写入，或先用 `wrangler kv key put` 上传快照与版本键。

### 免费套餐与 KV 模型限制（演示级可用，正式生产需注意）

- Workers Free 套餐限制 **CPU 10ms/请求**（不支持配置 `limits.cpu_ms`，强制配置会报 `code: 100328` 拒绝上传）、内存 128MB、KV 写配额 1000 次/天（同一键约 1 次/秒频率限制）。当前已把 SQL 引擎改为预编译 WASM、快照改为二进制加载/导出以压低 CPU 开销；首次冷启动或首次写入仍可能比常规请求慢数秒（墙钟时间）。
- KV 为最终一致性存储，多 isolate 并发写入是「后写覆盖」模型，没有跨实例事务锁；并发写密集或多人同时编辑场景存在覆盖风险。若要支撑高并发正式业务，建议升级 Workers Paid 并改用 D1 / Durable Objects，或按之前讨论的前后端分离方案部署在带持久磁盘的服务器上。
