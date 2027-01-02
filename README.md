# Celerova

Celerova 是面向「人 + AI Agent」协同工作的任务管理产品。当前仓库已完成目标目录重构：保留既有产品页面结构、路由层级和主要交互，页面数据全部通过真实 `/api/v1/**` 请求进入内存 Mock 后端，同时具备独立的插件扩展能力。

## 当前范围

- 当前只交付可交互产品原型，不实现真实业务表、ORM、迁移、生产鉴权、真实 Agent 执行和外部系统集成。
- 基础产品接口契约位于 `@celerova/contracts`；原型实现位于 `@celerova/prototype-api`（97 个基础契约对应 97 个 Mock 端点）。
- `packages/core` 与 `packages/console/src/server` 已建立目标目录骨架，但当前仅包含 `README.md` / `.gitkeep` 占位文件：不含可执行源码、`package.json`（`core`）、路由、业务规则或数据表，也不参与当前构建和运行。
- 功能扩展不放进 `packages/`。本地开发的独立插件放在 `plugins/<name>/`，打包后由 Comlino 安装到 `extensions/`。`plugins/` 当前为含 `README.md` 的空白源码根目录。
- 浏览器只调用契约定义的 `/api/v1/**` 端点。Mock 数据只存在于 `prototype-api` 的 Store 和 fixture 中，不进入 React 组件或客户端 bundle。
- 旧 Next.js、`apps/web-shell`、`packages/task-app`、`packages/task-core`、根目录旧 `src/`、`presets/`、旧 SQLite 业务实现及过时的旧架构计划/规格文档均已删除。

## 开发框架

### 整体

- pnpm workspace、Node.js 22.11+（兼容 Node 24）、ESM、TypeScript strict
- `apps/portal` 是唯一 Portal 壳和组合根
- Comlino 负责应用宿主、扩展生命周期、HTTP 宿主、资源授权与 UI 模块装配
- Pactor 负责前端模块协议、Sitemap/Runtime、页面路由与页面插槽

### 前端开发框架与规范

- React 19、Vite 8、Pactor App/Runtime 1.82、Pactor Pro 0.3、Comlino Web UI Modules、TanStack Query 5
- 复杂交互页面以原生 React 为主线，位于 `packages/console/src/clients/<feature>/`
- Pactor 页面路由与页级访问声明位于 `packages/console/src/pages/sitemap.yaml` 及每个独立路由的最小 `.page.yaml`
- YAML/DSL 页面是可选的正式页面实现方式，不是强制前置条件；React 页面仅保留满足 Pactor 路由和授权所需的最小入口
- 浏览器数据请求固定经过：`页面/组件 → feature API → @celerova/contracts → 宿主 HttpAdapter → /api/v1/**`
- `apps/portal/src/web/host/http-adapter.ts` 是浏览器唯一允许直接 `fetch()` 的位置
- 服务端状态使用 TanStack Query；页面局部 UI 状态使用 React 本地状态；可分享的筛选/视图状态放入 URL
- 全局视觉变量由 `apps/portal/src/web/styles/tokens.css` 提供；分层样式位于 `packages/console/src/clients/shared/styles/*.css`，独立新组件可按需使用 CSS Modules，不引入第二套主题
- 图标统一使用 `lucide-react`

### 后端开发框架与规范

- Comlino 0.5.2、Cordis 4 RC、`ApiRegistry`、共享 Fastify 宿主
- `@celerova/contracts` 是基础产品的纯契约包：路径、方法、operationId、TypeBox/JSON Schema、静态类型、访问策略、资源码和错误；不依赖 React、Pactor、Node、Cordis 或实现代码
- 契约是描述值和 schema，不是基类；`prototype-api` 与未来的正式实现各自提供 handler，共同引用同一契约，可共用通用 `bindContract(contract, handler)`
- `@celerova/prototype-api` 是当前基础产品 Mock 端点提供者：
  - Cordis Component + 资源声明 + 内存 Store + 确定性 fixture
  - 每个端点一个文件：`src/<feature>/endpoint/<action>-<feature>.endpoint.ts`，每文件恰好一次 `bindContract`
  - `register-<feature>-endpoints.ts` 只汇总注册，不直接绑定路由
  - 写操作更新共享的进程内 Store，刷新页面可见；重启服务恢复固定 seed
- 正式后端阶段（当前仅占位）：
  - `packages/console/src/server` 实现同一批基础契约的端点绑定与响应映射
  - `packages/core` 承载领域规则、服务、仓储、事务和迁移
  - 正式端点接管后停用并删除整个 `prototype-api`，同一时间只允许一个基础端点提供者
- 当前没有 Celerova 业务数据库；`.data/comlino/control.db` 仅为 Comlino 框架控制面存储。`pnpm-lock.yaml` 中的 `better-sqlite3` 是框架控制面的传递依赖，不是业务持久化。

## 模块职责

| 模块 | 职责 |
|---|---|
| `apps/portal` | 唯一 Portal 壳、Comlino 组合根、应用导航、Pactor/Vite 宿主和浏览器 `HttpAdapter` |
| `packages/contracts` | 基础产品 HTTP 接口的唯一契约来源；框架无关 |
| `packages/console` | 基础产品页面与客户端模块；原生 React 为复杂交互主线，`src/pages` 提供 Pactor 路由入口 |
| `packages/console/src/server` | 正式后端阶段基础产品端点适配层；当前仅 README/.gitkeep 占位 |
| `packages/core` | 正式后端阶段领域核心模块；当前仅 README/.gitkeep 占位 |
| `packages/prototype-api` | Cordis 组件、Mock 端点、feature Store、确定性 fixture 与基础资源声明 |
| `plugins/<name>` | 独立功能扩展源码工程；独立版本、构建、安装和生命周期 |
| `extensions` | Comlino 管理的已安装扩展制品，生成状态且被 Git 忽略 |
| `tests/fixtures/plugin-probe` | 独立全栈插件夹具，验证扩展契约、端点、React 页面、DSL 页面和页面插槽 |

当前运行时数据链路：

```text
React 页面 / Pactor DSL
  → feature API
  → @celerova/contracts
  → 宿主 HttpAdapter
  → /api/v1/**
  → 当前端点提供者（基础原型为 prototype-api；扩展为各自 server）
  → Store + fixture
```

正式后端阶段保持契约、页面和请求路径不变，以 `console/server` 与 `@celerova/core` 替换 `prototype-api`。

## 目录结构

```text
celerova/
├── apps/portal/                    # Portal 壳、宿主配置、应用级 sitemap、浏览器入口
├── packages/
│   ├── contracts/                  # 基础产品契约；test/.gitkeep 为测试目录占位
│   ├── console/                    # 基础产品客户端、Pactor 页面、样式
│   │   ├── resources/i18n/         # 正式阶段资源文案目录占位
│   │   └── src/server/             # 正式后端占位目录（README/.gitkeep，无可执行源码）
│   ├── core/                       # 正式核心模块占位目录（README/.gitkeep，无可执行源码）
│   └── prototype-api/              # Mock 端点、Store、fixture、资源声明
├── plugins/                        # 本地独立插件源码区（当前仅 README.md）
├── extensions/                     # Comlino 安装制品（运行生成、Git 忽略）
├── config/                         # Comlino 扩展启用清单与生成 lock
├── tests/                          # 契约、架构、扩展、E2E、视觉和夹具测试
│   ├── architecture/
│   ├── contracts/
│   ├── e2e/
│   ├── extensions/
│   ├── fixtures/plugin-probe/
│   ├── unit/
│   └── visual/
├── docs/                           # 产品资料、目标设计、开发计划与插件开发指南
├── scripts/                        # 构建、安装、检查和测试启动脚本
├── pnpm-workspace.yaml
└── package.json
```

`pactor.module.json` 中的 `target: "innospots-web-shell@3"` 是 Pactor Module 协议值，不代表旧 `apps/web-shell` 应用。

## 快速开始

环境要求：Node.js `>=22.11 <25`、pnpm `10.27.0`。项目依赖使用仓库配置的 registry；如本机尚未配置访问令牌，请先完成环境准备。

```bash
pnpm install
pnpm dev
```

打开 <http://127.0.0.1:3000>。`pnpm dev` 会依次构建契约与基础模块、把基础扩展安装到 `extensions/`，再启动 Vite 与 Comlino 同端口开发宿主。

演示账号：

| 账号 | 密码 | 角色 |
|---|---|---|
| `admin` | `admin123` | 原型管理员，可读写 |
| `viewer` | `viewer123` | 受限查看者，写操作由真实 Guard 返回 403 |

## 页面路由

| 路由 | 页面 |
|---|---|
| `/login` | 登录 |
| `/workspace` | 工作台、今日工作/我的任务/待审核、AI 计划预览 |
| `/projects` | 项目概览/列表/泳道/甘特/日历、成员、进度、设置与项目详情 |
| `/tasks/board` | 保存视图、看板/列表/Agent 视图、过滤标签、固定导航和任务详情面板 |
| `/tasks/detail?taskId=<id>` | 三栏任务详情、协作、关系、审核、交付物和运行记录 |
| `/milestones` | 里程碑列表、详情抽屉、关联任务、验收与归档 |
| `/messages` | 消息分类、已读/稍后处理、订阅偏好 |
| `/members` | 成员名册、类型筛选和成员入口 |
| `/tasks/settings` | 字段与标签、状态方案、字段权限矩阵 |
| `/settings/themes` | 外观与主题 |

## Mock 数据行为

- 初始数据由确定性 fixture 构造，默认时间为固定值，业务写操作使用递增时间和确定性 ID。
- 创建、编辑、拖拽、评论、里程碑关联、通知处理、设置保存等操作会更新同一进程内的 Store；刷新页面后修改仍可见。
- 重启服务会重新创建 Store 并恢复初始 seed，不落业务数据库。
- `.data/comlino/control.db` 仅是 Comlino 框架控制面（会话、角色、扩展锁等）的本地存储，不是 Celerova 业务数据库。
- `.data/`、`extensions/` 和 `.tmp/` 都是运行生成目录，已加入 `.gitignore`。

## 常用命令

```bash
pnpm dev                 # 构建基础模块、装配基础扩展并启动开发宿主
pnpm build               # 构建契约、模块、扩展制品和 Portal 生产产物
pnpm typecheck           # 检查全部 workspace 类型
pnpm lint                # ESLint + 架构边界门禁
pnpm test                # Vitest：契约、架构、组件、端点与扩展测试
pnpm check               # 契约结构 + typecheck + lint + test
pnpm test:e2e            # Playwright 端到端与网络/认证/交互验证
pnpm test:visual         # Playwright 固定视口与数据视觉回归
```

## 从哪里查询规范与测试

| 想了解的内容 | 查询位置 |
|---|---|
| 整体架构、模块依赖、目录标准、原型替换流程 | `docs/task-factor-refactoring-design.md` |
| 独立插件工程、契约、Cordis 后端、React/DSL 页面与生命周期 | `docs/extension-authoring.md` |
| Agent 开发规范、前后端框架约束、测试与浏览器验证要求 | `AGENTS.md` |
| 版本变更记录与命名规范 | `changelog/`（`AGENTS.md` 中的 Changelog Rules） |
| 已完成实施计划与验证记录 | `docs/superpowers/plans/2027-01-01-task-factor-refactoring.md` |
| 视觉规范与产品上下文 | `DESIGN.md`、`PRODUCT.md` |
| 目录/依赖边界测试 | `tests/architecture/` |
| 契约目录与唯一性测试 | `tests/contracts/` |
| Mock 端点、Store、跨域一致性测试 | `packages/prototype-api/test/`、`tests/unit/` |
| Portal/Console 路由与组件测试 | `apps/portal/test/`、`packages/console/test/` |
| 插件完整生命周期夹具与测试 | `tests/fixtures/plugin-probe/`、`tests/extensions/` |
| 浏览器端到端与视觉回归 | `tests/e2e/`、`tests/visual/` |

## 浏览器端到端验证（ego-browser）

Agent 在真实浏览器中验证页面时，必须使用 `ego-browser` 技能，不使用 Playwright API 代替：

1. 启动 `pnpm dev`，确认 `http://127.0.0.1:3000` 可访问。
2. 运行 `ego-browser skill` 读取当前技能规范。
3. 用 `ego-browser nodejs` 创建 TaskSpace、打开 `/login`，使用 `admin / admin123` 登录。
4. 逐页验证主要路由与关键交互，并检查浏览器网络请求全部命中 `/api/v1/**`、没有 `/api/runtime/**`。
5. 结束后调用 `await task.finish({ keep: [] })`，再停止开发服务。

示例脚本骨架（具体选择器以现场页面状态为准）：

```js
const task = await createTaskSpace('celerova-browser-e2e')
const page = task.page('p1')

await page.goto('http://127.0.0.1:3000/login')
const snapshot = await page.snapshot()
console.log(snapshot)

const api = await page.fetch('/api/v1/tasks')
console.log({ status: api.status })

await task.finish({ keep: [] })
```

## 功能扩展机制

功能扩展是独立的插件工程，不是主工程 `packages/` 下的业务子包。每个扩展可独立拥有 `src/contracts`、Cordis `src/server`、`src/clients`、`src/pages` 和资源声明；安装与启停完全由 Comlino 扩展生命周期管理。

本地开发时，在 `plugins/<name>/` 创建独立工程；根工作区通过 `plugins/*` 发现它进行构建和测试，但宿主运行时只加载 `config/extensions.portal.yaml`、`config/extensions.portal.lock.yaml` 与 `extensions/` 中的已安装制品。

高层流程：

```bash
pnpm --filter <plugin-package> build
pnpm exec comlino extension validate plugins/<name>
pnpm exec comlino extension pack plugins/<name> --format tgz --out .tmp/<name>.tgz
pnpm exec comlino extension install .tmp/<name>.tgz --format tgz --target portal
pnpm exec comlino extension enable <extension-id> --target portal
pnpm exec comlino extension plan --target portal --out .tmp/extensions-plan.json
pnpm exec comlino extension apply .tmp/extensions-plan.json
pnpm --filter @celerova/portal build
```

扩展页面加入菜单时，只需在 `apps/portal/src/server/yaml/sitemap.yaml` 增加全局 `pageId` 导航项，不修改 Portal、`console` 或 `core` 的 TypeScript/React 实现。完整规范与参考夹具见 `docs/extension-authoring.md` 和 `tests/fixtures/plugin-probe/`。

## 许可证

见 [`LICENSE`](LICENSE)。
