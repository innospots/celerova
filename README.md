# Celerova · AI Agent 任务协作平台

Celerova 是一个面向「人 + AI Agent（Bot）」协同工作的轻量任务管理平台。以任务为核心业务事实，以人为决策与审核主体，支持工作空间、项目多视图、里程碑、状态方案、字段字典、过滤标签、消息中心、交付审核、Agent 运行管理以及嵌入业务范围的 AI 对话与计划预览。

## 技术栈

- **运行时与框架**：Next.js `16.5.3`（App Router）、React `19.3.1`、Node.js（建议 ≥ 20.9，开发与脚本验证使用 Node 22）
- **UI 与模块体系**：
  - Pactor 正式版 **`1.82.0`**：`pactor-app`、`@pactor-app/*`（ui / blocks / chat / runtime / core / shell / module-pack 等）
  - Pactor Pro 正式版 **`0.3.0`**：`@pactor-pro/components`、`@pactor-pro/blocks`、`@pactor-pro/i18n`、`@pactor-pro/license`
  - 业务 UI 模块包 `task-app`（通过 `@pactor-app/module-pack` 打包为 Pactor 模块，挂载到宿主壳工程 `innospots-web-shell`）
- **存储与数据**：`better-sqlite3`（本地 SQLite 数据库，WAL 模式），本地单库事务、乐观锁 `version`、状态机守卫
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

### SQLite 数据库

- 默认数据库文件：`.data/tasks.sqlite`（`.data/` 已被 gitignore 忽略）。
- 服务首次打开数据库时自动执行迁移（`src/modules/store/migrations.ts`）并写入基础预设数据（预设任务类型、状态方案、标签等）。
- 状态迁移守卫、审核限制、工作空间/项目权限与乐观锁版本校验均在服务端命令层与查询层强制执行。设置页中的「字段权限矩阵」目前为本地配置组件（只输出权限矩阵草稿，尚未接入后端字段级拦截）。

### 常用环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `TASK_DB_PATH` | `<根目录>/.data/tasks.sqlite` | 指定 SQLite 数据库文件路径（测试可用 `:memory:`） |
| `SKIP_DEMO_SEED` | 未设置 | 设为 `1` 时跳过 `postinstall` 首次造数 |
| `FORCE_DEMO_SEED` | 未设置 | 设为 `1` 时强制安装造数（忽略 CI / 非空库守卫） |
| `PACTOR_PRO_KEY` | 未设置 | Pactor Pro 商业授权 Key（未配置时仅打印未授权警告，组件仍可正常渲染；正式部署建议配置有效 Key） |
| `PACTOR_LOCAL_SOURCE` | 未设置 | 设为 `1` 时测试/脚本才允许将 Pactor 别名指回本地 `../pactor` 源码仓（默认关闭） |

### 造数与备份脚本

| 命令 | 说明 |
|---|---|
| `pnpm install`（postinstall） | 首次安装自动离线初始化演示数据（空库时执行） |
| `pnpm seed:init` | 手动离线初始化演示数据（无需启动服务；非空库自动跳过） |
| `pnpm seed:init -- --force` | 强制追加一批演示数据（幂等设计，可能增加部分非幂等记录，谨慎用于正式数据） |
| `pnpm seed:demo` | 在线造数脚本（要求目标服务已启动，通过 HTTP 接口写入） |

可选在线造数参数：`SEED_BASE_URL`（默认 `http://localhost:3000`）、`SEED_USERNAME` / `SEED_PASSWORD`、`TASK_DB_PATH`。`seed-demo-data.mjs` 运行前会在 `.data/` 下生成 `-backup-before-seed-<时间戳>.sqlite` 数据库备份（`init-demo-data.mjs` 首次空库初始化产生的临时备份会自动清理）。

## 仓库结构

```text
.
├── apps/
│   └── web-shell/                 # 宿主壳工程（innospots-web-shell）：路由装配、登录鉴权、API 路由、SQLite 后端桥接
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
│   └── modules/                   # 后端核心：SQLite store、迁移、领域服务、权限/鉴权、HTTP handler 工厂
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
- **状态迁移守卫**：状态方案定义 `defaultStatus`、状态类别（`todo / active / waiting / review / blocked / done / canceled`）、合法迁移、必填字段、前置条件（AST）与确认文案；迁移在 SQLite 事务内校验 `version` 乐观锁并写入活动与 outbox 记录。
- **UI 组件规范**：界面基础组件优先使用 Pactor UI / Pactor Pro（表格使用 `DataTable`，消息提示统一使用声明式 `Message`，删除确认使用 `Popconfirm`，详情抽屉/弹层使用 `Drawer` / `Dialog`），图标取自 Pactor `Icon` 白名单。
- **权限与审计**：写操作校验工作空间/项目成员身份与命令权限；列表、聚合与导航按可见范围在服务端过滤，不提供前端伪隔离。

## 相关文档

- 产品方案原文：`docs/AI-Agent-Task-Platform-Product-Design-v1.1.docx`
- 产品方案分析：`docs/AI-Agent-Task-Platform-Product-Design-v1.1-Analysis.md`
- 组件抽取方案：`docs/AI-Agent-Task-Platform-Component-Extraction-Plan.md`
- 设计与产品上下文：`DESIGN.md`、`PRODUCT.md`
- 许可证：`LICENSE`
