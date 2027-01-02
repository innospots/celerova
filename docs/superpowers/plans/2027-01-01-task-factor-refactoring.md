# Celerova `task_factor` 目标态重构 Implementation Plan

> **执行状态：已完成（2027-01-02，当前产品原型基线）**
>
> 所有阶段与步骤均已落地并勾选。基线验证结果：`pnpm install --frozen-lockfile`、`pnpm build`、`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm check` 全部通过；共 17 个测试文件、76 项 Vitest 测试通过，其中包含独立全栈插件完整生命周期测试；Playwright 端到端 20 项、视觉回归 10 项通过；`pnpm dev` 实机启动并通过 `ego-browser` 完成浏览器端到端检查（登录、9 个主要页面、项目五视图、任务筛选、详情页签、主题保存刷新持久化；业务数据经 `/api/v1/**` 请求，无 `/api/runtime/**`）。目标目录骨架（`plugins/`、`packages/core/`、`packages/console/src/server/` 等）已用 README/.gitkeep 占位文件补齐，但不含可执行后端实现。
>
> **For agentic workers:** 后续变更按本计划的任务顺序和验收门禁执行；完整验证通过前不得标记完成。

**Goal:** 一次执行到目标态：建立 `apps/portal`、`@celerova/contracts`、`@celerova/console`、`@celerova/prototype-api`，完整保留现有前端页面结构，让全部页面业务数据经过契约和真实 `/api/**` 请求进入 Mock 端点与进程内 Store，验证独立插件扩展的完整生命周期，最后删除全部旧 Next.js、`web-shell`、`task-app`、`task-core` 和 SQLite 结构。

**Architecture:** Portal 是唯一组合根；`console/client` 只消费基础契约，`prototype-api` 只实现基础契约并提供确定性 fixture 与内存 Store；两者互不 import。功能扩展是独立插件工程，可位于可选目录 `plugins/<name>/` 或外部仓库，通过 Comlino 制品安装到 `extensions/`，不进入 `packages/`。当前阶段为 `packages/core` 和 `packages/console/src/server` 保留目标目录骨架，但只放 README/.gitkeep 占位，不含可执行实现、业务数据库、迁移或真实后端。

**Tech Stack:** Node 22.11+ LTS（兼容 Node 24）、pnpm 10.27、TypeScript 5.9 strict、Comlino 0.5.2、Pactor App 1.82.0、Pactor Pro 0.3.0、React 19.3.1、Vite 8.4、`@fastify/middie` 9.4（仅 Portal dev）、TanStack Query 5、TypeBox/JSON Schema、语义 CSS 变量 + 分层样式文件（新增独立组件可选 CSS Modules）、Vitest、Testing Library、Playwright、ESLint flat config、Prettier。

---

## 执行约束

- 仓库根目录固定为 `/Users/yxy/works/ai-innos/celerova`；设计基线为 `docs/task-factor-refactoring-design.md`。不改动同级的 `comlino`、`pactor` 或其他框架仓库。
- 下文阶段只表示同一次交付中的执行顺序，不是分阶段上线，也不是中间交付版本。开始执行后连续完成到最终验证；不得在仍保留双运行框架、双数据源或旧目录时停止。
- 不提供新旧并存、兼容层、旧 URL 重定向、按页迁移开关、Mock/真实分支或临时业务数据库。旧源码在迁移期间只作为页面结构和行为参考，不进入新构建图。
- 当前保留 `packages/core`、`packages/console/src/server` 的目录骨架和 README/.gitkeep 占位文件，但不在其中创建可执行源码、`package.json`（`core`）、路由、迁移或真实后端；不安装业务 ORM/SQLite 驱动，不执行 `postinstall` 建库或造数。`@celerova/core` 仍是正式后端阶段的目标模块。
- 现有页面结构、信息层级、三栏工作台、五种项目视图、页签、弹窗、抽屉、详情深链和关键交互是迁移基线；不得用少量示例页替代。页面数据只能来自 `页面 → feature API → contracts → /api/** → Mock endpoint → 内存 Store/fixture`。
- `console`、Portal 和客户端产物不得 import `prototype-api`、fixture、Node、Cordis、旧 SQLite 或旧应用源码；不得有 `isMock`/`NODE_ENV` 数据源切换，也不得在组件内保留业务假数组。
- 功能扩展源码不进入 `packages/`。`plugins/` 是本地独立插件源码根目录，当前以 `plugins/README.md` 占位；需要时在其下创建 `plugins/<name>/`。`extensions/` 是 Comlino 管理的安装制品目录；两者不混用。测试夹具放 `tests/fixtures/`，不属于产品扩展。
- 不主动创建 Git commit 或分支。每一步的命令验证是继续条件；若进入 Git 提交动作，必须等待用户明确要求。
- 修改或新增文件前读取其目录适用的 `AGENTS.md`。旧 `apps/web-shell/AGENTS.md` 只约束待删除的旧目录，不能作为新 Portal 的实现依据。

## 基线与接口清单

### 页面与组件归属

| 路由 | 目标归属 | 必须迁移的组件/区域 | 页面数据域 |
| --- | --- | --- | --- |
| `/login` | `apps/portal` 应用页 | 现有分栏品牌、登录表单、提交和失败反馈 | Comlino 会话与固定原型用户；不新增产品登录契约 |
| `/workspace` | `console:workspace` | `WorkspaceWorkbench`、`PlanChatPanel`、`PlanInlinePreviewCard`、`ProSummaryOrFallbackPanel` | workspace、project、member、task、milestone、label、plan-preview |
| `/projects` | `console:project` | `ProjectWorkbench`、`ProjectDetailDialog`、概览/列表/泳道/甘特/日历、项目 AI 计划 | project、project-member、task、field、label、milestone、member、plan-preview |
| `/tasks/board` | `console:task` | `TaskBoardView`、`AgentWorkloadPanel`、`SavedQueryNavPanel`、看板/列表/Agent 视图与详情入口 | task query/command、field、label、member、saved-query、navigation、run、review |
| `/tasks/detail` | `console:task` | `TaskDetailPage`、`TaskDetailShell`、`TaskCollaborationPanel`、`TaskRelationsPanel`、`TaskReviewPanel`、`TaskRunsPanel`、插件槽 | task、project、member、collaboration、relation、review、artifact、run、agent |
| `/milestones` | `console:milestone` | `MilestonesView`、列表、抽屉、汇总卡、关联任务和状态流转 | milestone、project、member、task |
| `/messages` | `console:notification` | `NotificationCenterView`、五类导航、未读/已读/稍后处理/偏好 | notification、member、task link |
| `/members` | `console:member` | `MembersView`、统计、类型筛选、名册和设置入口 | member、capability、appearance |
| `/tasks/settings` | `console:settings` | `TaskSettingsView`、`TaskFieldsSettings`、`StatusSchemeDesigner`、`FieldAccessMatrix`、`LabelDictionaryCard`、`FieldDraftEditor` | field、task-type fields、label、status scheme、member |
| `/settings/themes` | `console:appearance` | 主题、颜色模式、导航外观、预览和保存 | appearance |

共享辅助代码的归属：

- `chat-session-store.ts`、`plan-chat.ts` 迁入 `clients/workspace` 或 `clients/project` 的复用边界，最终只保留一份 `clients/shared` 计划预览客户端，供两页使用。
- `field-dictionary-utils.ts`、`label-colors.ts`、`saved-query-utils.ts` 是被页面消费的纯展示适配逻辑，分别迁入所属 feature 的 `models/`；不迁入旧 `task-core` 的查询或业务规则。
- 旧 `task-app.css` 按宿主与产品样式拆分：Portal 只保留 `apps/portal/src/web/styles/tokens.css` 和 `global.css`，Console 按共享布局、工作台、看板、详情、里程碑、消息、设置与外观拆入 `packages/console/src/clients/shared/styles/*.css`；新增独立组件可按需使用 CSS Modules，不保留跨 feature 的单体样式文件。
- 现有 `ProOrFallbackView`、`OpenSourceTaskFallback`、Pro 视图和回退视图都保留；Pro 组件仍是 UI 能力，不承担插件加载。

### 产品 HTTP 操作清单

路径统一收敛到 `/api/v1/**`。旧 `/api/tasks/query` 与 `/api/tasks/commands` 在目标态改为 `/api/v1/tasks/query`、`/api/v1/tasks/commands`；旧 `/api/settings/appearance`、`/api/themes/[skin]` 改为 `/api/v1/appearance` 与静态 token。Comlino 自有的 `/api/auth/**`、`/api/sitemap`、`/api/pages/:id`、`/api/fragments/:id` 不重写、不定义为 Celerova 业务契约。

| 契约 feature | 必须覆盖的操作 |
| --- | --- |
| `appearance` | `GET /api/v1/appearance`；`PATCH /api/v1/appearance` |
| `capability` | `GET /api/v1/capabilities` |
| `workspace` | `GET /api/v1/workspace`；`POST /api/v1/workspace/plan-preview` |
| `project` | `GET/POST /api/v1/projects`；`GET/PATCH /api/v1/projects/:id`；`GET/POST /api/v1/projects/:id/members` |
| `member` | `GET /api/v1/members` |
| `task` | `GET/POST /api/v1/tasks`；`GET/PATCH/DELETE /api/v1/tasks/:id`；`POST /api/v1/tasks/query`；`POST /api/v1/tasks/commands`；`GET /api/v1/tasks/:id/children`；`PUT /api/v1/tasks/:id/parent`；`GET/PUT /api/v1/tasks/:id/labels` |
| `field` | `GET/POST /api/v1/fields`；`GET/PATCH /api/v1/fields/:id`；`GET/PUT /api/v1/task-types/:typeId/fields` |
| `label` | `GET/POST /api/v1/labels`；`PATCH /api/v1/labels/:id` |
| `milestone` | `GET/POST /api/v1/milestones`；`GET/PATCH/DELETE /api/v1/milestones/:id`；`GET/POST /api/v1/milestones/:id/tasks`；`PATCH/DELETE /api/v1/milestones/:id/tasks/:taskId` |
| `saved-query` | `GET/POST /api/v1/saved-queries`；`GET/PATCH/DELETE /api/v1/saved-queries/:id`；`POST /api/v1/saved-queries/:id/execute` |
| `navigation` | `GET/POST /api/v1/navigation`；`PATCH/DELETE /api/v1/navigation/:id`；`GET /api/v1/navigation/dimension-values` |
| `notification` | `GET /api/v1/notifications`；`PATCH /api/v1/notifications/:id`；`GET/PUT /api/v1/notifications/preferences`；`POST /api/v1/notifications/read` |
| `collaboration` | comments `GET/POST`、单条 `PATCH/DELETE`、history `GET`；watchers `GET`、watch `POST/DELETE`；activity `GET`；relations `GET/POST`、单条 `DELETE` |
| `review` | `/api/v1/tasks/:id/reviews` `GET/POST`、`/:reviewId` `PATCH`；`/api/v1/tasks/:id/artifacts` `GET/POST` |
| `agent` | `/api/v1/agent-profiles` `GET/POST`、`/:id` `GET/PATCH`、`/:id/tokens` `GET/POST`；`DELETE /api/v1/bot-tokens/:id` |
| `run` | `/api/v1/runs` `GET`、`/:id` `GET`、`/:id/claim` `POST`、`/claim-next` `POST`、`/:id/context` `GET`、`/:id/heartbeat` `POST`、`/:id/events` `POST`、`/:id/report` `POST`、`/:id/control` `POST`；`/api/v1/agent/runs/claim` `POST`；`/api/v1/tasks/:id/runs` `GET/POST` |

目录的复数 `contracts/`、`clients/`、`pages/`、`server/` 是固定约定，feature 和实现文件使用单数 kebab-case。每个 HTTP 操作一个 `<action>-<feature>.contract.ts`；端点一个文件一个路由。

---

## Phase 1：目标工作区与自动门禁

### Task 1: 建立只包含目标模块的工作区和质量命令

**Files:**
- Modify: `package.json`
- Modify: `pnpm-workspace.yaml`
- Modify: `pnpm-lock.yaml`
- Modify: `.gitignore`
- Modify: `eslint.config.mjs`
- Modify: `tsconfig.json`
- Modify: `vitest.config.ts`
- Create: `tsconfig.base.json`
- Create: `prettier.config.mjs`
- Create: `playwright.config.ts`
- Create: `scripts/check-boundaries.mjs`
- Create: `tests/architecture/workspace.test.ts`

**Interfaces:**
- Consumes: 当前源码只作为只读迁移基线。
- Produces: 根命令只构建和检查 `apps/portal`、`packages/contracts`、`packages/console`、`packages/prototype-api` 及以后真实存在的插件；旧目录不进入这些命令的目标集合。

- [x] **Step 1: 先写目标工作区约束测试**

```ts
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const rootPackage = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

describe('target workspace', () => {
  it('uses the product-prototype toolchain and has no legacy runtime dependencies', () => {
    expect(rootPackage.devDependencies).not.toHaveProperty('next')
    expect(rootPackage.devDependencies).not.toHaveProperty('eslint-config-next')
    expect(rootPackage.dependencies ?? {}).not.toHaveProperty('better-sqlite3')
    expect(rootPackage.dependencies ?? {}).not.toHaveProperty('@celerova/task-core')
    expect(rootPackage.scripts).toHaveProperty('check')
    expect(rootPackage.scripts).toHaveProperty('test:e2e')
    expect(rootPackage.scripts).toHaveProperty('test:visual')
  })
})
```

- [x] **Step 2: 运行测试确认旧基座失败**

Run: `pnpm exec vitest run tests/architecture/workspace.test.ts`
Expected: FAIL，因为当前根依赖仍包含 Next、Next ESLint 和 SQLite。

- [x] **Step 3: 替换根工作区与脚本**

最终 `pnpm-workspace.yaml` 直接采用目标配置；旧应用、旧包和旧数据库源码在 Task 16 已全部删除，不保留中间过渡成员：

```yaml
packages:
  - apps/*
  - packages/*
  - plugins/*
```

根 `package.json` 使用以下命令面和依赖边界：

```json
{
  "type": "module",
  "packageManager": "pnpm@10.27.0",
  "engines": { "node": ">=22.11 <25" },
  "scripts": {
    "dev": "node scripts/dev.mjs",
    "build": "pnpm build:contracts && pnpm build:modules && pnpm install:base && pnpm --filter @celerova/portal build",
    "build:contracts": "pnpm --filter @celerova/contracts build",
    "build:modules": "pnpm --filter @celerova/console build && pnpm --filter @celerova/prototype-api build",
    "install:base": "node scripts/install-base-modules.mjs",
    "typecheck": "pnpm -r --if-present typecheck",
    "lint": "eslint . && node scripts/check-boundaries.mjs",
    "test": "vitest run",
    "test:unit": "vitest run",
    "test:e2e": "playwright test --project=e2e",
    "test:visual": "playwright test --project=visual",
    "check": "node scripts/check-contracts.mjs && pnpm typecheck && pnpm lint && pnpm test"
  }
}
```

版本矩阵锁定为：`@comlino/*` 0.5.2、`@pactor-app/*` 1.82.0、`@pactor-pro/*` 0.3.0、`cordis` 4.0.0-rc.14、React/React DOM 19.3.1、Vite 8.4.x、TypeScript 5.9.x、TanStack Query 5.x、`@sinclair/typebox` 0.34.x、Vitest 3.2.x、Testing Library 16.x、Playwright、ESLint 10、Prettier。删除根清单直接声明的 Next、Next ESLint、Tailwind、`better-sqlite3`、`@celerova/task-core` 和旧 Pactor Shell；`better-sqlite3` 只允许作为 `@comlino/core → @mikro-orm/sqlite` 的控制面传递依赖留在 lockfile 中，不得被任何 workspace manifest 直接声明为业务依赖。新增 TypeBox、TanStack Query、Vite React 插件、React 类型、Playwright、Prettier、`eslint-plugin-import-x`。执行 `pnpm install` 后以 lockfile 固定实际补丁版本。

`.gitignore` 保留依赖、`.env*`、构建产物、`coverage/`、`playwright-report/`、`test-results/`，并加入 `**/dist/`、`**/dist-module/`、`**/*.tgz`、`.data/`、`extensions/`、`.tmp/`；`config/extensions.portal.lock.yaml` 不忽略，由扩展生命周期生成并随工程保存。

- [x] **Step 4: 配置 TypeScript、Vitest、ESLint 和 Playwright**

`tsconfig.base.json` 开启 `strict`、`noUncheckedIndexedAccess`、`exactOptionalPropertyTypes`、`verbatimModuleSyntax`、`moduleResolution: "Bundler"`；根 `tsconfig.json` 只做 references。`vitest.config.ts` 使用 `jsdom` 作为组件测试默认环境，API/架构测试通过文件头 `// @vitest-environment node` 切到 Node。`playwright.config.ts` 定义 `e2e` 与 `visual` 项目，固定 `baseURL: http://127.0.0.1:3000`、`locale: zh-CN`、`timezoneId: Asia/Shanghai`、`colorScheme: light`，由测试专用启动脚本先构建并启动 Portal。

ESLint 与 `scripts/check-boundaries.mjs` 共同配置并强制以下边界：

- `packages/contracts/src/**` 禁止 import React、Pactor、Comlino、Cordis、Node 和任何服务端/客户端实现。
- `packages/console/src/clients/**` 禁止 import `@celerova/prototype-api`、`fixture`、`node:*`、`cordis` 和任何 `server/`。
- `apps/portal/src/web/**` 禁止 import `@celerova/prototype-api` 和 Node 模块。
- `plugins/**` 与 `tests/fixtures/**` 不得被 `apps/*`、`packages/*` 的 manifest 依赖。
- 所有包禁止 `@celerova/*/src/*` 深路径引用；只允许包公开 exports。

`scripts/check-boundaries.mjs` 用 Node `fs` 扫描 workspace `package.json`、`src` import、旧路径和扩展清单，检查循环依赖、基础包对具体插件的依赖、客户端对服务端的依赖、契约对框架的依赖以及旧栈残留。发现问题时打印 `文件:行` 和非零退出码。

最终 `eslint .` 覆盖整个仓库；不存在把旧源码排除在 lint、构建或安装范围之外的例外。

- [x] **Step 5: 验证工作区门禁**

Run:
```bash
pnpm install
pnpm exec vitest run tests/architecture/workspace.test.ts
pnpm typecheck
node scripts/check-boundaries.mjs
```
Expected: 测试通过，所有命令退出码为 0；随后按契约、Mock、Console、Portal 顺序继续同一轮交付。

---

## Phase 2：契约层

### Task 2: 建立纯契约基础设施和完整操作清单

**Files:**
- Create: `packages/contracts/package.json`
- Create: `packages/contracts/tsconfig.json`
- Create: `packages/contracts/src/index.ts`
- Create: `packages/contracts/src/shared/contract.ts`
- Create: `packages/contracts/src/shared/errors.schema.ts`
- Create: `packages/contracts/src/shared/ids.ts`
- Create: `packages/contracts/src/shared/pagination.schema.ts`
- Create: `packages/contracts/src/shared/resources.ts`
- Create: `packages/contracts/src/shared/schemas.ts`
- Create: `packages/contracts/src/shared/index.ts`
- Create: `scripts/check-contracts.mjs`
- Create: `tests/contracts/expected-operations.ts`
- Create: `tests/contracts/catalog.test.ts`

**Interfaces:**
- Produces `defineContract`、`ContractDefinition`、共享错误/分页 schema、稳定资源码和 ID 类型；后续两个契约任务都只依赖这些纯类型与 TypeBox。
- 契约是描述值、静态类型和运行时 schema，不是基类；契约包不提供 handler、Store、客户端或框架适配。

- [x] **Step 1: 写契约目录完整性测试**

`tests/contracts/expected-operations.ts` 按“产品 HTTP 操作清单”写出全部 `{ method, path, operationId, feature, resource }`，一条 HTTP 方法一条记录。`catalog.test.ts` 导入 `packages/contracts/src/index.ts` 导出的 `ALL_CONTRACTS`，断言：

```ts
const keys = ALL_CONTRACTS.map((contract) => contract.operationId)
expect(new Set(keys).size).toBe(keys.length)
expect(new Set(ALL_CONTRACTS.map((contract) => `${contract.method} ${contract.path}`)).size).toBe(
  ALL_CONTRACTS.length
)
expect(
  ALL_CONTRACTS.map(({ operationId, method, path, feature }) => ({
    operationId,
    method,
    path,
    feature
  }))
).toEqual(
  expect.arrayContaining(
    EXPECTED_OPERATIONS.map(({ operationId, method, path, feature }) => ({
      operationId,
      method,
      path,
      feature
    }))
  )
)
```

再断言每个资源码只出现一种语义，分页响应、错误响应和实体 schema 都能通过 TypeBox 值校验。先运行 `pnpm exec vitest run tests/contracts/catalog.test.ts`，此时因契约模块不存在而失败。

- [x] **Step 2: 实现纯契约类型与公共 schema**

```ts
import type { TSchema } from '@sinclair/typebox'

export type ContractMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type ContractScope = 'tenant' | 'workspace' | 'project'

export type ContractAccess =
  | { readonly type: 'public' }
  | { readonly type: 'authenticated' }
  | { readonly type: 'resource'; readonly resource: string; readonly scope: ContractScope }

export type ContractDataScope =
  | {
      readonly require: 'tenant' | 'workspace' | 'project'
      readonly workspaceMembership?: boolean
      readonly projectMembership?: boolean
    }
  | { readonly require: 'none'; readonly reason: string }

export interface ContractDefinition<
  Params extends TSchema = TSchema,
  Query extends TSchema = TSchema,
  Body extends TSchema = TSchema,
  Response extends TSchema = TSchema
> {
  readonly operationId: string
  readonly feature: string
  readonly method: ContractMethod
  readonly path: string
  readonly summary: string
  readonly access: ContractAccess
  readonly dataScope: ContractDataScope
  readonly request: { readonly params?: Params; readonly query?: Query; readonly body?: Body }
  readonly response: Response
  readonly errors: readonly string[]
}

export function defineContract<
  Params extends TSchema,
  Query extends TSchema,
  Body extends TSchema,
  Response extends TSchema
>(contract: ContractDefinition<Params, Query, Body, Response>) {
  return contract
}
```

`errors.schema.ts` 定义框架外层解包后的错误数据结构和稳定错误码集合 `VALIDATION_FAILED`、`RESOURCE_NOT_FOUND`、`RESOURCE_CONFLICT`、`AUTH_FORBIDDEN`、`SERVICE_UNAVAILABLE`；`pagination.schema.ts` 定义 `limit`、`cursor`、`total` 与列表参数字段；`ids.ts` 为 task/project/milestone/field/label/comment/review/run 等 ID 定义带 `title` 的非空字符串 schema；`resources.ts` 统一导出基础产品的资源码。

`scripts/check-contracts.mjs` 扫描 `packages/contracts/src`，检查每个 `*.contract.ts` 恰好调用一次 `defineContract(` 且使用统一的 `WORKSPACE_SCOPE`，并确认 `shared/contract.ts` 存在；operationId、method+path、资源码和响应 schema 的完整性由 `tests/contracts/catalog.test.ts` 断言，根 `pnpm check` 同时运行两者。

- [x] **Step 3: 建立资源码规则**

基础产品资源码固定为 `celerova.<feature>:<action>`，页面读取使用对应 feature 的 `:view` 资源，写操作使用契约声明的精确资源码。页面资源、契约资源和未来正式 server 必须复用 `resources.ts` 的同一字符串；原型期只有 `prototype-api` 通过 `registrar.resources(...)` 注册，`console` 不创建 `resource-catalog.yaml`。

- [x] **Step 4: 验证纯契约包**

Run:
```bash
pnpm install
pnpm --filter @celerova/contracts build
pnpm --filter @celerova/contracts typecheck
node scripts/check-contracts.mjs
node scripts/check-boundaries.mjs
```
Expected: 构建和边界检查通过；`packages/contracts/package.json` 的 dependencies 只有 TypeBox，不出现 React、Pactor、Comlino、Cordis 或 Node 类型依赖。

### Task 3: 定义工作、配置和效率域契约

**Files:**
- Create: `packages/contracts/src/appearance/appearance.schema.ts`
- Create: `packages/contracts/src/appearance/{get,update}-appearance.contract.ts`
- Create: `packages/contracts/src/capability/list-capabilities.contract.ts`
- Create: `packages/contracts/src/workspace/{get-workspace,preview-workspace-plan}.contract.ts`
- Create: `packages/contracts/src/project/project.schema.ts`
- Create: `packages/contracts/src/project/{list,create,get,update}-project.contract.ts`
- Create: `packages/contracts/src/project/{list,add}-project-member.contract.ts`
- Create: `packages/contracts/src/member/member.schema.ts`
- Create: `packages/contracts/src/member/list-members.contract.ts`
- Create: `packages/contracts/src/task/task.schema.ts`
- Create: `packages/contracts/src/task/{list,create,get,update,delete,query,command}-task.contract.ts`
- Create: `packages/contracts/src/task/{list-task-children,set-task-parent,get-task-labels,replace-task-labels}.contract.ts`
- Create: `packages/contracts/src/field/field.schema.ts`
- Create: `packages/contracts/src/field/{list,create,get,update}-field.contract.ts`
- Create: `packages/contracts/src/field/{get,update}-task-type-fields.contract.ts`
- Create: `packages/contracts/src/label/label.schema.ts`
- Create: `packages/contracts/src/label/{list,create,update}-label.contract.ts`
- Create: `packages/contracts/src/milestone/milestone.schema.ts`
- Create: `packages/contracts/src/milestone/{list,create,get,update,delete}-milestone.contract.ts`
- Create: `packages/contracts/src/milestone/{list,add,update,remove}-milestone-task.contract.ts`
- Create: `packages/contracts/src/saved-query/saved-query.schema.ts`
- Create: `packages/contracts/src/saved-query/{list,create,get,update,delete,execute}-saved-query.contract.ts`
- Create: `packages/contracts/src/navigation/navigation.schema.ts`
- Create: `packages/contracts/src/navigation/{list,create,update,delete}-navigation.contract.ts`
- Create: `packages/contracts/src/navigation/list-dimension-values.contract.ts`
- Create: 每个 feature 的 `index.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify: `tests/contracts/expected-operations.ts`

**Interfaces:**
- Produces 上表全部工作管理操作的 method、path、operationId、schema、access 和 dataScope。
- 每个响应 schema 描述 Comlino 外层 `{ success, code, data }` 中的 `data`，不重复包装响应信封。

- [x] **Step 1: 按清单逐操作编写契约**

以任务更新为例，完整文件形态为：

```ts
import { Type, type Static } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { ApiErrorCodes } from '../shared/errors.schema.js'
import { TaskId } from '../shared/ids.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskSchema, UpdateTaskBodySchema } from './task.schema.js'

export const UpdateTaskContract = defineContract({
  operationId: 'celerova.task.update',
  feature: 'task',
  method: 'PATCH',
  path: '/api/v1/tasks/:id',
  summary: '更新任务',
  access: workspaceAccess(TASK_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: {
    params: Type.Object({ id: TaskId }),
    body: UpdateTaskBodySchema
  },
  response: TaskSchema,
  errors: [
    ApiErrorCodes.validation,
    ApiErrorCodes.notFound,
    ApiErrorCodes.conflict,
    ApiErrorCodes.forbidden
  ]
})

export type UpdateTaskBody = Static<typeof UpdateTaskBodySchema>
```

- [x] **Step 2: 保持现有页面消费的数据密度**

列表契约的 `data` 结构保留页面已有键名，如 `{ rows }`、`{ projects }`、`{ members }`、`{ milestones }`、`{ labels }`、`{ counts }`、`{ items }`。不得为了统一而改成页面无法直接使用的抽象 `items`，也不得把页面字段塞进契约后由旧 DTO 数据库决定。只为页面需要的展示计算保留在客户端模型；服务端过滤、排序、分页、汇总字段由对应契约显式声明。

- [x] **Step 3: 检查路径与访问声明**

列表脚本核对本任务包含的每条 method/path 与“产品 HTTP 操作清单”一致；分页/筛选参数使用 query schema；写操作使用 body schema；带 `:id` 的操作都有 params schema。当前原型是单工作空间，基础契约统一声明 `WORKSPACE_SCOPE` 和 workspace 级资源访问，不信任 URL query 作为数据域来源，也不使用 `skipAuth`/`skipPermission`。

- [x] **Step 4: 运行契约测试**

Run:
```bash
pnpm exec vitest run tests/contracts/catalog.test.ts
pnpm --filter @celerova/contracts build
```
Expected: 本任务涉及的契约 unique 检查、schema 编译检查通过；剩余未实现 feature 在清单中仍显式记录，Task 4 补齐后全量通过。

### Task 4: 定义协作、通知、审核、Agent 和运行域契约

**Files:**
- Create: `packages/contracts/src/notification/notification.schema.ts`
- Create: `packages/contracts/src/notification/{list,update,read,get-preferences,update-preferences}-notification.contract.ts`
- Create: `packages/contracts/src/collaboration/{comment,relation,activity}.schema.ts`
- Create: `packages/contracts/src/collaboration/{list,create,update,delete}-comment.contract.ts`
- Create: `packages/contracts/src/collaboration/{get-comment-history,list-watchers,watch,unwatch,list-activity,list,create,delete}-relation.contract.ts`
- Create: `packages/contracts/src/review/{review,artifact}.schema.ts`
- Create: `packages/contracts/src/review/{list,create,update}-review.contract.ts`
- Create: `packages/contracts/src/review/{list,create}-artifact.contract.ts`
- Create: `packages/contracts/src/agent/agent-profile.schema.ts`
- Create: `packages/contracts/src/agent/{list,create,get,update}-agent-profile.contract.ts`
- Create: `packages/contracts/src/agent/{list,create,revoke}-agent-token.contract.ts`
- Create: `packages/contracts/src/run/run.schema.ts`
- Create: `packages/contracts/src/run/{list,get,claim,claim-next,get-context,heartbeat,append-event,report,control,claim-agent-run}-run.contract.ts`
- Create: `packages/contracts/src/run/{list,start}-task-run.contract.ts`
- Create: 每个 feature 的 `index.ts`
- Modify: `packages/contracts/src/index.ts`
- Modify: `tests/contracts/expected-operations.ts`

**Interfaces:**
- Produces 剩余全部 `/api/v1/**` 产品操作；每个操作同样一文件、一个 operationId。
- `agent-token` 的创建响应是唯一显式携带一次性 token 的响应，并在契约注释中标记敏感字段；其他契约不能回传 token 或 secret。

- [x] **Step 1: 编写协作与审核契约**

评论、关注、活动、关联、审核和 artifact 的操作沿用当前单工作空间的 `WORKSPACE_SCOPE`，任务归属由 Store 内任务数据校验。评论 history 与单条更新/删除明确区分；review 状态只表达页面现有审核流转，不引入真实业务审批规则；artifact 创建请求保持页面需要的名称、类型、版本和内容引用字段。

- [x] **Step 2: 编写通知与 Agent 契约**

通知列表 query 支持分类、`unreadOnly`、`snoozed`、limit/cursor；批量已读接受 ids 和分类过滤；偏好读取/更新按成员域范围。Agent profile、token、run 各操作沿用页面取得的数据形状，`watch`、`snooze` 等页面写动作继续由 `PATCH /notifications/:id` 表达，不新增页面专用魔法端点。

- [x] **Step 3: 编写 run 生命周期契约**

保留 claim、claim-next、agent claim、context、heartbeat、events、report、control 和 task runs 全组操作。run 的控制动作包含 `expectedVersion`；事件追加包含递增 sequence；报告包含交付摘要；上下文响应能驱动现有 `TaskRunsPanel` 的全部按钮和状态显示。原型 handler 可以让假执行立即到达确定状态，但契约和 UI 不删除中间状态。

- [x] **Step 4: 全量校验契约**

Run:
```bash
pnpm exec vitest run tests/contracts/catalog.test.ts
pnpm --filter @celerova/contracts build
pnpm --filter @celerova/contracts typecheck
node scripts/check-boundaries.mjs
```
Expected: `ALL_CONTRACTS` 与 `EXPECTED_OPERATIONS` 完全对应；operationId、method+path 无重复；契约包没有框架 import；`pnpm --filter @celerova/contracts build` 退出码为 0。

---

## Phase 3：Mock 后端与全部端点

### Task 5: 建立 `prototype-api` 扩展骨架、共享状态和通用绑定

**Files:**
- Create: `packages/prototype-api/package.json`
- Create: `packages/prototype-api/tsconfig.server.json`
- Create: `packages/prototype-api/tsconfig.test.json`
- Create: `packages/prototype-api/extension.yaml`
- Create: `packages/prototype-api/resource-catalog.yaml`
- Create: `packages/prototype-api/src/contributions.ts`
- Create: `packages/prototype-api/src/component.ts`
- Create: `packages/prototype-api/src/register.ts`
- Create: `packages/prototype-api/src/shared/contract-binding.ts`
- Create: `packages/prototype-api/src/shared/prototype-state.ts`
- Create: `packages/prototype-api/src/shared/prototype-store.ts`
- Create: `packages/prototype-api/src/shared/mock/fixture-slice.ts`
- Create: `packages/prototype-api/src/shared/mock/seed.generated.ts`
- Create: `packages/prototype-api/src/shared/domain.ts`
- Create: `packages/prototype-api/src/shared/errors.ts`
- Create: `packages/prototype-api/src/shared/ids.ts`
- Create: `packages/prototype-api/src/shared/serializers.ts`
- Create: `packages/prototype-api/src/shared/task-query.ts`
- Create: `packages/prototype-api/test/harness.ts`
- Create: `packages/prototype-api/test/catalog-parity.test.ts`
- Create: `packages/prototype-api/test/error-states.test.ts`

**Interfaces:**
- Produces 一个 Comlino 后端扩展，通过 Cordis Component 获取 `ApiRegistry`，用 `bindContract(contract, handler)` 注册路由。
- `PrototypeStore` 在每次创建应用时构造，持有该进程全部 feature Store 共享的实体表、版本号、ID 计数器和固定时钟；不使用模块级可变单例。

- [x] **Step 1: 先写 Mock 服务生命周期与持久性测试**

测试用独立应用实例完成：

1. 读取 appearance 和 capabilities，断言固定 seed 数据。
2. PATCH appearance，随后同一实例 GET 读到新值。
3. 构造第二个全新应用实例，GET 恢复固定 seed。
4. 用不存在 ID 调用 GET，断言真实 404 错误 envelope。
5. 用缺少对应资源的固定主体请求，断言真实 403，不在 handler 中返回 `{ forbidden: true }`。

- [x] **Step 2: 实现契约到 `ApiRegistry` 的通用绑定**

```ts
import type { ContractDefinition } from '@celerova/contracts'
import type { ApiRegistry, RouteRequest } from '@comlino/service'
import type { PrototypeStore } from './prototype-store.js'

export function bindContract(
  api: ApiRegistry,
  contract: ContractDefinition<any, any, any, any>,
  store: PrototypeStore,
  handler: ContractHandler
): void {
  api.register({
    ...contractMetadata(contract),
    access: contract.access as never,
    dataScope: contract.dataScope as never,
    schema,
    handler: (request: RouteRequest) =>
      handler({
        store,
        actorId: store.resolvePrincipal(request.context.principal),
        params: request.params ?? {},
        query: request.query ?? {},
        body: request.body ?? {},
        request
      })
  })
}
```

实际实现的契约泛型兼容边界收敛在 `src/shared/contract-binding.ts` 内；每个端点文件只声明业务 handler，不复制方法、路径、访问策略或 schema。

- [x] **Step 3: 建立每个应用实例独立的状态**

`createPrototypeState()` 返回一个全新的数据库表与原型配置，`PrototypeStore` 在其上提供共享状态能力：

```ts
export function createPrototypeState(): {
  db: PrototypeDatabase
  config: PrototypeConfig
  fixedClock: string
}
```

`PrototypeDatabase` 保存 project、member、task、field、label、milestone、savedQuery、navigation、notification、comment、activity、relation、review、artifact、agentProfile、run、workspace 等实体数组，`PrototypeConfig` 保存 appearance、navigation、capabilities、status scheme、field access、通知偏好和 agent token 等原型配置。feature Store 通过构造函数接收同一个 `PrototypeStore`，共享 `db`、`config`、`nextSequence()`、`now()`、`resolvePrincipal()` 和幂等缓存，因此任务标签、里程碑关联、评论数量和通知计数能在同一请求链中保持一致。

固定时钟基线为 `2027-01-02T01:00:00.000Z`，`PrototypeStore.now()` 每次调用按固定一秒递增；新实体通过 `nextSequence()` 生成确定性 ID。seed 与 Store 不使用 `Math.random()`、`Date.now()` 和 `crypto.randomUUID()`。

- [x] **Step 4: 实现扩展声明和资源注册**

`extension.yaml` 声明 `id: celerova.prototype-api`、`version: 0.1.0`、`category: domain`、`targets: [portal]`、`backend.contributions: ./dist/server/contributions.js`、`backend.components.portal: ./dist/server/component.js`。`contributions.ts` 在启动前声明 `resource-catalog.yaml` 中全部基础产品资源码；`component.ts` 创建本应用唯一的 `PrototypeStore`，由 `register.ts` 汇总注册全部路由，各端点文件再构造自己的 feature Store。`package.json` 只依赖基础契约和 Comlino/Cordis 服务端能力，不依赖 React、Pactor、console、core 或扩展。

- [x] **Step 5: 实现 appearance、capability、workspace 三个小域并验证骨架**

目录固定为：

```text
packages/prototype-api/src/
├── appearance/{endpoint,mock}/
├── capability/endpoint/              # 能力声明为固定值，不创建空 mock 目录
└── workspace/{endpoint,mock}/
```

appearance 的 GET/PATCH 读写同一 Store；capability 返回固定的 Pro/Agent/协作能力声明；workspace 返回工作空间、统计与页面初始范围。每个 endpoint 文件只调用一次 `bindContract`。

Run:
```bash
pnpm install
pnpm --filter @celerova/prototype-api build
pnpm --filter @celerova/prototype-api test
```
Expected: 应用能启动，`/api/v1/appearance` 和 `/api/v1/capabilities` 响应成功；写后刷新保留、重建应用恢复 seed；404/403 来自框架边界。

### Task 6: 覆盖工作管理全链路 Mock 数据和写操作

**Files:**
- Create: `packages/prototype-api/src/project/{endpoint,mock}/`
- Create: `packages/prototype-api/src/member/{endpoint,mock}/`
- Create: `packages/prototype-api/src/task/{endpoint,mock}/`
- Create: `packages/prototype-api/src/field/{endpoint,mock}/`
- Create: `packages/prototype-api/src/label/{endpoint,mock}/`
- Create: `packages/prototype-api/src/milestone/{endpoint,mock}/`
- Create: `packages/prototype-api/src/saved-query/{endpoint,mock}/`
- Create: `packages/prototype-api/src/navigation/{endpoint,mock}/`
- Create: `packages/prototype-api/test/work-management.test.ts`
- Create: `packages/prototype-api/test/milestone.test.ts`
- Modify: `packages/prototype-api/src/register.ts`
- Modify: `packages/prototype-api/resource-catalog.yaml`

**Interfaces:**
- Produces 工作台、项目、任务、字段、标签、里程碑、保存视图和固定导航的全部读端点与写端点。
- 列表筛选、排序、分页、保存视图执行、任务 query/command 在 Store 层执行，页面不获取全量后自行伪装服务端能力。

- [x] **Step 1: 建立页面初始打开所需的确定性种子**

fixture 至少覆盖：

- 多项目、项目成员、负责人和项目进度；一个空项目用于展示空状态。
- 任务跨多个状态列、优先级、负责人、日期、标签、自定义字段、父子任务、项目与里程碑归属；任务数量足以同时展示列表、看板、泳道、甘特、日历和统计。
- 活跃/归档字段、标签、任务类型字段绑定、状态方案和字段权限关系；一个无权限字段和一个有错误校验的字段。
- 多个里程碑及其关联任务、主归属、豁免、完成和归档状态。
- 保存视图、固定导航、导航维度值和执行结果。
- 与上述数据一致的成员、活动、通知、运行、审核引用，避免详情打开后出现断链。

fixture 按实体放在 `mock/<entity>.fixture.ts`，Store 放在 `mock/<entity>.store.ts`。seed 只由 `prototype-api` 读取。

- [x] **Step 2: 实现任务查询、命令与关联写入**

`task.store.ts` 至少实现：

- 列表与详情读取，过滤、排序、游标/页码分页。
- 创建、更新、删除、乐观版本冲突 `409`。
- `/tasks/query` 按 QuerySpec 过滤/排序/分组并返回页面需要的 `rows` 与聚合字段。
- `/tasks/commands` 处理状态变化、完成、重开、移动、批量更新和现有 command payload；操作后递增版本并写 activity。
- 父子关系、标签替换、children 查询和非法环检测。
- 任务创建、更新、状态变化同时更新所属项目、里程碑汇总，并在同一 state 中追加对应的通知/activity 记录。

- [x] **Step 3: 实现项目、字段、标签和里程碑 Store**

项目成员写入后，项目成员关系和成员页数据在同一 state 中可见；创建项目返回稳定 ID，随后可按 ID 读取。字段/标签按页面顺序保存，归档只是设置状态而不删除历史引用。任务类型字段绑定支持整组 PUT，重复字段校验失败返回已知 `VALIDATION_FAILED`。里程碑任务关联支持新增、修改主归属/豁免、移除，并实时重算完成率、逾期和未排期统计。

- [x] **Step 4: 实现保存视图与导航**

保存视图 CRUD 与 execute 复用 task store 的查询逻辑；固定导航 CRUD 保存顺序和维度；dimension-values 从字段/task store 的当前值派生。所有查询均遵循同一工作空间数据域，不从 query 参数信任 tenant/workspace。

- [x] **Step 5: 写工作管理端点集成测试**

测试对 `task.create → update → labels → move/command → milestone add → query → delete` 做连续请求，断言每一步后续读取都看到一致结果；重启新 state 后恢复固定初始值；移动端命令重复提交用旧 `expectedVersion` 得到 409。

Run:
```bash
pnpm --filter @celerova/prototype-api test -- work-management
pnpm --filter @celerova/prototype-api build
```
Expected: 所有工作管理端点有真实响应；不存在只注册 GET 或只在 UI 假写的情况。

### Task 7: 覆盖协作、通知、审核与 Agent 运行域

**Files:**
- Create: `packages/prototype-api/src/collaboration/{endpoint,mock}/`
- Create: `packages/prototype-api/src/notification/{endpoint,mock}/`
- Create: `packages/prototype-api/src/review/{endpoint,mock}/`
- Create: `packages/prototype-api/src/agent/{endpoint,mock}/`
- Create: `packages/prototype-api/src/run/{endpoint,mock}/`
- Create: `packages/prototype-api/test/collaboration.test.ts`
- Create: `packages/prototype-api/test/notifications.test.ts`
- Modify: `packages/prototype-api/src/register.ts`
- Modify: `packages/prototype-api/resource-catalog.yaml`

**Interfaces:**
- Produces 任务详情页、消息页、Agent 视图和运行/审核面板需要的全部端点。
- token 创建只返回一次明文 token；列表只返回掩码/元数据；注销后端点拒绝该 token 的模拟调用。

- [x] **Step 1: 实现评论、关注、活动和任务关联**

评论支持根评论、回复、编辑、删除和历史；关注切换更新 watchers 与当前用户关系；activity 在同一 state 追加固定格式记录；relation 支持类型、方向、重复/自关联校验和删除。任务详情后续读取与活动计数同步变化。

- [x] **Step 2: 实现通知与偏好**

通知列表返回五类统计、未读计数、未读/稍后处理筛选和分页；单条 PATCH 支持已读/未读/稍后处理；批量 read 与单条操作共享 Store；偏好 PUT 后再次 GET 可见，重启恢复 seed。

- [x] **Step 3: 实现审核与 artifact**

review 的创建、更新与列表保持不同实体关系；artifact 创建追加版本并关联任务/审核。审核通过、退回、撤回等展示状态可由测试命令推进，但不在原型中引入真实权限审批事务；状态变化必须更新 Store 并生成页面可见结果。

- [x] **Step 4: 实现 Agent profile、token 和 run 生命周期**

agent profile 支持创建/编辑/读取；token 列表和一次性创建、注销。run Store 提供 claim、claim-next、agent claim、context、heartbeat、events、report 和 control；控制包括 pause/resume/cancel/retry 等现有动作，并用 `expectedVersion` 返回冲突。示例操作脚本可在 UI 中连续执行 claim → heartbeat → event → report 并读取新状态。

- [x] **Step 5: 写跨域一致性测试**

测试 `task comment → activity/notification count → task detail reload`、`run report → task runs/review`、`review patch → task detail/review list`、`token create → revoke → unauthorized`。测试不仅断言 HTTP status，还断言后续读取的 Store 数据。

Run:
```bash
pnpm --filter @celerova/prototype-api test
pnpm --filter @celerova/prototype-api build
```
Expected: 全部 Mock feature 测试通过。

### Task 8: 做端点目录、数据和失败路径的完整验收

**Files:**
- Create: `packages/prototype-api/test/catalog-parity.test.ts`
- Create: `packages/prototype-api/test/error-states.test.ts`
- Create: `packages/prototype-api/test/plans.test.ts`
- Create: `tests/architecture/endpoints.test.ts`

**Interfaces:**
- Produces 对 97 个基础契约与 97 个 Mock 端点一一对应的可重复后端验收；任何缺失或多余路由都会让测试失败。

- [x] **Step 1: 校验契约与注册路由一一对应**

`catalog-parity.test.ts` 通过测试 harness 捕获 `ApiRegistry.register()` 的实际路由，对比 `ALL_CONTRACTS` 的 id、method、path、access、dataScope、schema 和响应状态；缺路由、重复路由或额外路由都失败。`tests/architecture/endpoints.test.ts` 同时核对一个端点文件恰好调用一次 `bindContract`、feature 注册文件不直接绑定、fixture 只从生成的 seed 克隆，以及源码中不存在空目录或遗留的 `prototype-api/src/server`。

- [x] **Step 2: 验证确定性错误与状态**

固定触发方式：

- 不存在 ID → 真实 `NotFoundError` 404。
- 空标题/非法状态/错误字段类型 → 框架 schema 校验 400。
- 旧 `expectedVersion` → `ConflictError` 409。
- 无对应写资源的第二个固定用户 → 宿主 Guard 403（由 Portal E2E 覆盖）。
- `proj-empty` 项目 → 列表成功但 rows 为空。
- `capability` 当前固定返回全部启用的 `proUi`/`agentRuns` 等能力；受限账号的禁用操作由真实资源授权 403 验证，不靠组件内的假判断。
- 计划预览对同一 workspace/project 输入返回固定顺序的摘要、阶段和候选任务；创建计划只写内存 Store，不调用外部服务。

- [x] **Step 3: 验证全部写端点至少覆盖一次**

按工作管理、协作、通知、审核、Agent 和运行场景表覆盖全部写域：每个写端点至少通过一次有效失败或有效成功请求，断言端点实际更新 Store 并可被后续读取；只有读取语义的端点不为了覆盖而伪造无关写操作。

- [x] **Step 4: 检查契约至 Handler 的复用和禁止项**

Run:
```bash
pnpm --filter @celerova/prototype-api test
pnpm exec vitest run tests/contracts/catalog.test.ts
pnpm --filter @celerova/contracts build
node scripts/check-boundaries.mjs
rg -n "Math\\.random|Date\\.now|crypto\\.randomUUID|better-sqlite3|mikro-orm|@celerova/core" packages/prototype-api/src
```
Expected: 前四条命令通过；最后一条搜索无结果。`prototype-api` 不包含数据库、迁移、业务服务分层或对扩展实现的引用。

---

## Phase 4：Console 与 Portal

### Task 9: 建立 Console Pactor 模块、页面入口、共享 API 和客户端基础

**Files:**
- Create: `packages/console/package.json`
- Create: `packages/console/extension.yaml`
- Create: `packages/console/pactor.module.json`
- Create: `packages/console/tsconfig.json`
- Create: `packages/console/tsconfig.declarations.json`
- Create: `packages/console/src/clients/index.tsx`
- Create: `packages/console/src/clients/shared/api/contract-path.ts`
- Create: `packages/console/src/clients/shared/api/console-api.ts`
- Create: `packages/console/src/clients/shared/api/console-fetcher.ts`
- Create: `packages/console/src/clients/shared/api/runtime-context.tsx`
- Create: `packages/console/src/clients/shared/components/AsyncState.tsx`
- Create: `packages/console/src/clients/shared/components/ConsoleExtensionSlot.tsx`
- Create: `packages/console/src/clients/shared/hooks/use-console-appearance.ts`
- Create: `packages/console/src/clients/shared/hooks/use-route-query.ts`
- Create: `packages/console/src/clients/shared/hooks/use-unread-notification-count.ts`
- Create: `packages/console/src/clients/shared/styles/*.css`
- Create: `packages/console/src/pages/sitemap.yaml`
- Create: 每个页面的最小 `.page.yaml`：
  - `packages/console/src/pages/workspace.page.yaml`
  - `packages/console/src/pages/projects.page.yaml`
  - `packages/console/src/pages/task-board.page.yaml`
  - `packages/console/src/pages/task-detail.page.yaml`
  - `packages/console/src/pages/milestones.page.yaml`
  - `packages/console/src/pages/messages.page.yaml`
  - `packages/console/src/pages/members.page.yaml`
  - `packages/console/src/pages/task-settings.page.yaml`
  - `packages/console/src/pages/appearance.page.yaml`
- Create: `packages/console/test/contract-client.test.ts`
- Create: `packages/console/test/page-routing.test.ts`

**Interfaces:**
- Produces `@celerova/console/client` 公开入口：页面组件、`createConsoleApi`、`useConsoleApi`、Portal 外壳需要的外观与通知摘要 hook、slot 组件与基础类型。它不导出任何服务端或 Mock 依赖。
- `useConsoleApi()` / `useConsoleFetcher()` 从 Pactor renderer context 的 `HttpAdapter` 创建请求能力，页面组件只接受注入的 fetcher/API，不直接调用 `fetch`。Portal 通过公开的 `useConsoleAppearance()` 和 `useUnreadNotificationCount()` 读取外壳外观与未读角标，不复制基础业务请求或 DTO。

- [x] **Step 1: 配置 Console 模块和根路径映射**

```json
{
  "id": "celerova.console",
  "name": "console",
  "basePath": "/console",
  "yamlRoot": "src/pages",
  "sitemap": "sitemap.yaml",
  "clientEntry": "src/clients/index.tsx",
  "actions": [],
  "target": "innospots-web-shell@3",
  "access": { "default": "authenticated" },
  "tailwind": { "enabled": false }
}
```

模块 `sitemap.yaml` 定义本地页面 id 与模块内路径；Portal 的菜单用 `pageId: celerova.console:<id>` 和产品根路径覆盖显示路由，例如：

```yaml
- id: workspace
  type: page
  pageId: celerova.console:workspace
  path: /workspace
  title: 工作台
```

`console` 是宿主直接维护的基础前端模块：`package.json` 的 name 为 `@celerova/console`，声明 `./manifest`、`./client` 和实际生成的 `./styles.css`（没有独立样式产物时不声明该 export）；`extension.yaml.frontend.modules` 以 `id: celerova.console`、`package: '@celerova/console'`、`targets: [portal]` 声明。Portal 将它列为编译依赖，使 Comlino 的模块发现和 Portal 的外壳 hook import 解析到同一份构建产物；独立功能插件不使用这种宿主依赖方式，而是采用 Task 14 的制品内 `path` 模式。

每个 `.page.yaml` 只声明页面 id、标题、资源访问策略和宿主组件，不在 YAML 中另写一份业务页面；现有复杂页面内容全部来自 `src/clients`。React 页面通过最小页面入口获得独立路由和页级授权，页内页签/弹窗不创建新页面。

页面 id 与产品根路径固定为：

| 模块本地 page.id | 全局 pageId | Portal 显示路径 |
| --- | --- | --- |
| `workspace` | `celerova.console:workspace` | `/workspace` |
| `projects` | `celerova.console:projects` | `/projects` |
| `task-board` | `celerova.console:task-board` | `/tasks/board` |
| `task-detail` | `celerova.console:task-detail` | `/tasks/detail` |
| `milestones` | `celerova.console:milestones` | `/milestones` |
| `messages` | `celerova.console:messages` | `/messages` |
| `members` | `celerova.console:members` | `/members` |
| `task-settings` | `celerova.console:task-settings` | `/tasks/settings` |
| `appearance` | `celerova.console:appearance` | `/settings/themes` |

- [x] **Step 2: 实现契约客户端和 Query 衔接**

`contract-path.ts` 从 `ALL_CONTRACTS` 解析 operationId 对应的 method/path，替换 params 并编码 query；`console-api.ts` 通过宿主 `HttpAdapter` 调用契约并把传输错误归一化为 `ConsoleApiError`；`console-fetcher.ts` 把现有页面使用的 fetch 风格接口适配到同一个 `HttpAdapter`，使组件不需要知道真实网络细节；`runtime-context.tsx` 从 Pactor renderer 注入的 `HttpAdapter` 创建这些能力。

同时实现 Portal 外壳所需的两个最小公开 hook：`useConsoleAppearance()` 通过 `api.appearance.get()` 返回当前设置，并暴露可映射到 Pactor 导航的 `navigation` 配置；`useUnreadNotificationCount()` 通过通知列表的未读摘要返回 `counts.all.unread`。两者与页面 feature 共用同一个 `ConsoleApi`，并通过 `celerova:appearance-changed`、`celerova:notifications-changed` 事件刷新；Portal 不再自行声明 DTO 或发送同类请求。

页面容器与 fetcher 的衔接方式：

```ts
export function WorkspacePage() {
  const fetcher = useConsoleFetcher()
  return <WorkspaceWorkbench fetcher={fetcher} onNavigate={useConsoleNavigate()} />
}
```

页面组件通过 fetcher 获取服务端状态并自行保留 loading/error/refetch/mutation 反馈，`AsyncState` 负责统一 loading/empty/error/forbidden 的呈现与重试按钮；Portal 顶层仍由 TanStack `QueryClientProvider` 管理会话/缓存边界。业务文案和页面原有布局由各 feature 保留。

- [x] **Step 3: 建立可卸载的插件前端贡献槽**

`ConsoleExtensionSlot` 不 import 任何具体扩展。它读取 Pactor 当前 `components` registry 中名称以 `celerova.slot.<slotId>.` 开头的条目，按完整注册名排序并逐项渲染，向贡献组件传当前页面上下文只读 props。至少提供以下稳定 slot id：

- `task-detail.sidebar`
- `task-detail.tabs`
- `task-detail.actions`
- `workspace.assistant`
- `project.detail`

扩展通过自己的 `extensions.components` 导出 `celerova.slot.task-detail.sidebar.<extension-id>` 形式的组件。停用或卸载扩展并重新构建后，该注册项消失，槽位无需改代码。

- [x] **Step 4: 编写路由与契约客户端测试**

测试覆盖：契约 path params/query/body 编码；Comlino envelope 错误转成类型化错误；slot 只渲染当前已注册组件且排序稳定；模块 sitemap 的本地页面 id 和 `/console` 前缀正确；不存在 `next/*` 和 `prototype-api` import。Portal 应用菜单如何把产品根路径挂到全局 pageId，在 Task 10 的宿主集成测试中验证。

Run:
```bash
pnpm install
pnpm --filter @celerova/console typecheck
pnpm --filter @celerova/console test
pnpm --filter @celerova/console build
```
Expected: Pactor module build 生成 `dist-module/`，测试通过，`dist-module/manifest.json` 中 id 为 `celerova.console`、basePath 为 `/console`。

### Task 10: 建立唯一 Portal、Comlino 宿主和真实 HTTP 适配

**Files:**
- Create: `apps/portal/package.json`
- Create: `apps/portal/tsconfig.json`
- Create: `apps/portal/index.html`
- Create: `apps/portal/vite.config.ts`
- Create: `apps/portal/tsconfig.server.json`
- Create: `apps/portal/vitest.config.ts`
- Create: `apps/portal/config/application.dev.yaml`
- Create: `apps/portal/config/bootstrap/roles.yaml`
- Create: `apps/portal/config/bootstrap/users.yaml`
- Create: `apps/portal/public/favicon.svg`
- Create: `apps/portal/src/server/app.ts`
- Create: `apps/portal/src/server/bootstrap.ts`
- Create: `apps/portal/src/server/dev.ts`
- Create: `apps/portal/src/server/main.ts`
- Create: `apps/portal/src/server/yaml/sitemap.yaml`
- Create: `apps/portal/src/server/yaml/layouts/admin.layout.yaml`
- Create: `apps/portal/src/server/yaml/layouts/login.layout.yaml`
- Create: `apps/portal/src/server/yaml/pages/login.page.yaml`
- Create: `apps/portal/src/server/yaml/pages/index.page.yaml`
- Create: `apps/portal/src/web/main.tsx`
- Create: `apps/portal/src/web/env.d.ts`
- Create: `apps/portal/src/web/host/App.tsx`
- Create: `apps/portal/src/web/host/AppToaster.tsx`
- Create: `apps/portal/src/web/host/context.ts`
- Create: `apps/portal/src/web/host/http-adapter.ts`
- Create: `apps/portal/src/web/host/CelerovaNavigation.tsx`
- Create: `apps/portal/src/web/styles/tokens.css`
- Create: `apps/portal/src/web/styles/global.css`
- Create: `scripts/install-base-modules.mjs`
- Create: `scripts/dev.mjs`
- Create: `config/extensions.portal.yaml`
- Generate: `config/extensions.portal.lock.yaml`（由安装流程生成，不手写）
- Create: `apps/portal/test/routes.test.ts`

**Interfaces:**
- Produces 唯一监听端口的 Comlino/Fastify + Vite 宿主；服务端负责扩展装载、认证、会话、数据域和 SPA 静态资源，浏览器只通过同一来源访问 `/api/**`。
- Portal 对 `@celerova/console` 有编译依赖，对 `prototype-api` 没有编译依赖；`prototype-api` 仅通过扩展配置安装。

- [x] **Step 1: 配置原型应用和安全边界**

`application.dev.yaml` 使用单应用 `celerova`、Comlino 支持的 `profile: dev`、单租户固定配置、`server.port: 3000`、内置 SQLite 只存 Comlino 认证/会话/扩展控制面数据并指向仓库根相对路径 `../../.data/comlino/control.db`、`extensionsRoot: ../../extensions`、`extensionsFile: ../../config/extensions.portal.yaml`、`lockFile: ../../config/extensions.portal.lock.yaml`、CSRF 开启、Cookie 名使用 `celerova_*`。不得添加 Celerova 业务表配置，也不自定义 Comlino 不支持的 `prototype` profile。

`config/extensions.portal.yaml` 只声明基础模块 `celerova.console` 与 `celerova.prototype-api`，版本均为 `0.1.0`、`targets.portal: true`。以后安装功能插件时只新增对应 extension id/version，不把插件加入 Portal 的 package.json。

- [x] **Step 2: 实现服务端组合根和开发中间件**

`app.ts` 导出 `createPortalApp(options)`，允许测试传入临时 `appRoot`、配置路径和扩展存储目录。它用 `loadApplicationConfig` 读取配置，用 `createPortalPreset({ applicationId, listen, profile: 'single', capabilities: { project: true }, tenant, moduleDigests: deployment.moduleDigests })` 创建单租户工作空间 + 项目模式，使用 `loadDeployment` 装载当前扩展和 lock；创建 `ComlinoApplication` 时组合 `preset.source` 与 `deployment.sources`、`preset.components` 与部署组件，并只把 `preset.entities` 作为控制面数据库实体，不在 Portal 注册业务 endpoint 或业务表。

`dev.ts` 按 Comlino `project-portal` 示例在同一个 HTTP listener 上挂 Vite middleware；`main.ts` 服务构建后的静态文件。`@fastify/middie` 作为 `@comlino/service` 的可选 peer，仅在开发中间件路径使用，因此必须作为 `apps/portal` 的 devDependency 显式声明。两者启动应用后都调用共享的 `bootstrap.ts`，由它幂等执行 Comlino `bootstrapPortal`，读取 `apps/portal/config/bootstrap/{roles,users}.yaml`。`scripts/dev.mjs` 完成 base module 构建/安装后启动 `apps/portal` dev，保证根命令 `pnpm dev` 可从未安装扩展的状态启动。

`vite.config.ts` 注册 `comlinoModules({ root: appRoot, target: 'portal', workspaceRoot: repoRoot, extensionsFile: resolve(repoRoot, 'config/extensions.portal.yaml'), storeRoot: resolve(repoRoot, 'extensions') })`，并为 React 与 Pactor 共享运行时配置 `resolve.dedupe`。`App.tsx` 读取 `virtual:comlino-modules` 导出的 `moduleExtensions`，用 `mergeModuleExtensions` 合并所有当前启用模块的 `components`、`actions` 和 `messages`，与 Portal 自有组件一起传给 `SitemapApp`；禁止逐个静态 import 具体插件。这样基础 `console` 与通过 `frontend.modules[].path` 安装的功能扩展都只在扩展启用时进入构建，停用后重新构建即消失。

`src/web/host/App.tsx` 用 TanStack `QueryClientProvider` 包裹 `SitemapApp`，把 `createPortalTransport()` 的 `pactorHooks` 传给 `SitemapApp.httpAdapter`，并在同一 Provider 下渲染 `AppToaster`，保留现有 `toastManager` 操作反馈；4xx 不自动重试，登出或会话主体变化时清空 Query cache。产品 feature API 通过 Pactor 页面上下文取得套用同一组 hooks 的 `HttpAdapter`，不另建一套客户端。

Portal 固定原型身份通过 Comlino 官方 bootstrap 配置创建，不写 Celerova 用户表。`bootstrap/roles.yaml` 为完整演示角色授予全部已注册基础资源，为受限角色只授予页面读取等基础资源并缺少部分管理与运行资源；`bootstrap/users.yaml` 至少提供对应的两个固定主体。两个主体在 `dev` 与构建后启动路径中均可登录，受限主体触发真实 403 供演示与测试。

- [x] **Step 3: 实现统一的 HTTP 适配和响应解包**

`http-adapter.ts` 返回两个使用同一传输实现的出口：

```ts
export interface PortalTransport {
  readonly pactorHooks: PactorHttpHooks
  readonly adapter: HttpAdapter
}

export function createPortalTransport(): PortalTransport {
  const pactorHooks: PactorHttpHooks = {
    request: withCsrfHeader,
    response: unwrapComlinoEnvelope,
  }
  const adapter: HttpAdapter = {
    async request(config) {
      const prepared = (await pactorHooks.request?.(config)) ?? config
      const response = await fetch(requestUrl(prepared), {
        method: (prepared.method ?? 'GET').toUpperCase(),
        headers: { ...prepared.headers, 'content-type': 'application/json' },
        body: prepared.body === undefined ? undefined : JSON.stringify(prepared.body),
        credentials: 'include',
      })
      const payload = await parseResponse(response)
      if (!response.ok) throw errorFromResponse(response.status, payload)
      return pactorHooks.response ? pactorHooks.response(payload) : payload
    },
  }
  return {
    pactorHooks,
    adapter,
  }
}
```

`unwrapComlinoEnvelope` 对 `{ success, code, data, message, requestId }` 成功时返回 `data`，失败时抛出包含 `code`、`message`、`details` 和 `requestId` 的类型化错误；请求使用同源 credentials，并每次从 cookie 读取最新 CSRF token。`adapter` 供产品 feature API 使用，`pactorHooks` 供 `SitemapApp` 的 sitemap/page 请求使用，两者不能维护两套解包逻辑。

- [x] **Step 4: 迁移设计 token、导航、登录和产品根路径**

`main.tsx` 在挂载 App 前按 Pactor UI/Blocks/Chat 所需样式（或等价的 `pactor-app/styles.css` 聚合入口）→ Pro components/blocks tokens/styles → Portal `styles/tokens.css` → `styles/global.css` 的顺序加载，让 Portal token 覆盖框架默认值；模块自身的客户端样式仍由 Comlino 虚拟模块注入。`tokens.css` 从 `.impeccable/design.json` 与原 `globals.css` 迁移现有墨黑/纸白/画布灰/语义色、明暗变量、字号、间距、圆角、阴影和层级；`global.css` 只保留宿主级 reset、滚动条、焦点和壳布局。Pactor 组件使用相同变量，不创建第二套主题系统。

`admin.layout.yaml` 保留现有侧边导航 + 内容布局；`CelerovaNavigation` 从原文件迁入 Portal，替换 `next/navigation` 为浏览器位置监听和 Pactor 导航上下文，使用 `@pactor-app/ui/ui` 的 `NavigationProvider`、`NavigationRoot`、`UserMenu` 和 `Icon` 原语实现分组、激活态、未读点、用户菜单、外观与设置入口，不 import `@pactor-app/shell` 的 `useShellAppearance`、`ShellUserMenu` 或旧外壳模块。导航外观来自 `@celerova/console/client` 的 `useConsoleAppearance()`，未读数量来自 `useUnreadNotificationCount()`；登出通过同一 Portal transport 调用 Comlino 会话退出，先清理 Query cache，再导航 `/login`。`login.page.yaml` 使用 Pactor `Login` 的分栏品牌结构，提交走 Comlino 官方会话接口。

`src/server/yaml/sitemap.yaml` 是唯一应用导航来源：声明 `/login`、`/` 跳到 `/workspace`，并为所有产品页引用 `celerova.console:<pageId>`。菜单显式声明产品根路径，不使用模块的 `/console` 前缀，例如 workspace 使用 `pageId: celerova.console:workspace`、`path: /workspace`；`/tasks/detail` 与 `/settings/themes` 以 `hidden: true` 保留可直达路由。这样 `/workspace`、`/tasks/detail?taskId=...` 直接访问由宿主匹配菜单路径并加载全局 pageId 对应页面。

- [x] **Step 5: 安装基础扩展并启动 Portal**

`scripts/install-base-modules.mjs` 只处理受宿主版本控制的基础模块：构建并执行 `comlino extension validate → pack → install → plan → apply`，生成或更新 lock；它不扫描、不安装 `plugins/` 源码。启动时浏览器加载 `SitemapApp sources={['/api/sitemap']} pageEndpoint='/api/pages/:id'`，原始 `/api/runtime/**` 路由不再出现。

`apps/portal/test/routes.test.ts` 验证统一 HTTP transport 的 Comlino envelope 解包、CSRF/credentials、错误映射，并解析应用 sitemap 断言全部产品根路径、隐藏深链、pageId 和资源声明正确；真实 `/api/sitemap`、`/api/pages/**` 响应和浏览器路由由 Task 13 的 Playwright 端到端测试继续验证。

Run:
```bash
pnpm install
pnpm build:contracts
pnpm build:modules
pnpm install:base
pnpm --filter @celerova/portal build
pnpm --filter @celerova/portal test
```
Expected: Portal 构建和路由测试通过，`extensions/` 生成不可变基础模块制品，lock 文件存在，`config.extensions.portal.yaml` 无旧扩展；访问 `/login` 显示真实 Comlino 登录页，而不是 Next 页面。

### Task 11: 迁移工作台、项目、任务视图和任务详情

**Files:**
- Create: `packages/console/src/clients/workspace/components/`
- Create: `packages/console/src/clients/project/components/`
- Create: `packages/console/src/clients/task/{components,models}/`
- Create: `packages/console/src/clients/shared/{components,models,styles}/`
- 迁入 `WorkspaceWorkbench.tsx`
- 迁入 `ProjectWorkbench.tsx`、`ProjectDetailDialog.tsx`
- 迁入 `TaskBoardView.tsx`、`TaskDetailPage.tsx`、`TaskDetailShell.tsx`
- 迁入 `TaskCollaborationPanel.tsx`、`TaskRelationsPanel.tsx`、`TaskReviewPanel.tsx`、`TaskRunsPanel.tsx`
- 迁入 `AgentWorkloadPanel.tsx`、`SavedQueryNavPanel.tsx`
- 迁入 `PlanChatPanel.tsx`、`PlanInlinePreviewCard.tsx`、`ProSummaryOrFallbackPanel.tsx`、`ProOrFallbackView.tsx`、`OpenSourceTaskFallback.tsx` 到公共复用边界
- 迁入 `field-dictionary-utils.ts`、`label-colors.ts`、`saved-query-utils.ts`、`task-data-source.ts`、`task-view-model.ts` 等展示适配逻辑到对应 `models/`
- Create: 对应 feature 单元/组件测试于各包 `test/` 或 feature `__tests__/`

**Interfaces:**
- Produces 四个主路由及所有页内区域、详情弹窗、任务详情深链和插件槽；组件不持有业务数据源。
- `TaskDetailPage` 读取 Pactor route query 的 `taskId`；缺失时保持原有选择空态，不改变页面结构。

- [x] **Step 1: 按组件迁移而不是重画页面**

逐个把原组件结构迁入上述 feature，保留已有结构、布局语义、图标、文案、按钮、页签、弹窗、抽屉和状态反馈；样式统一拆入 `clients/shared/styles/*.css` 的分层文件并使用语义 token，新增独立组件可按需使用 CSS Modules，不把整套页面改成 CSS Modules。先让组件通过 props 接收数据与命令，再由 `clients/index.tsx` 中的 page container 注入 `useConsoleFetcher()`，避免既改视觉又改数据流导致难以比对。

- [x] **Step 2: 接入工作台数据与写操作**

`WorkspaceWorkbench` 使用 workspace/project/member/task/milestone/label 查询；今日工作、我的任务、待审核页签从 Mock API 读取；快捷创建调用 task create；状态变化通过 task command；排序/筛选写 URL；AI 对话发送输入到 plan-preview，并用返回的固定候选计划更新预览和创建操作。

`use-route-query.ts` 读取 Pactor 路由 query，不直接创建第二套路由；搜索、当前范围、筛选、排序、分页、打开的任务详情都可通过 URL 分享和刷新恢复。

- [x] **Step 3: 接入项目五视图与详情弹窗**

保留范围切换、概览、列表、泳道、甘特、日历、项目视图/成员/进度/设置分区和项目详情弹窗。项目创建/修改、成员添加、任务创建、视图切换筛选、任务状态/日期移动和 AI 计划预览全部走对应 feature API；甘特/日历/看板使用 Mock 端点返回的数据，不在组件内生成演示行。

- [x] **Step 4: 接入任务看板和任务详情**

看板/列表/Agent 视图调用 task query/command；筛选、保存视图、固定导航调用 saved-query/navigation；自定义字段、标签、成员调用 field/label/member；拖拽先调用命令，失败按 `expectedVersion` 回滚缓存。`?taskId=` 深链调用 task get 并打开现有详情。

任务详情三栏结构保留：

- 左栏核心状态、项目、标题、统计、进度、属性与状态流转使用 task/project/member API。
- 中栏保存目标和步骤，交付审核 tab 调 review/artifact，协作/运行记录/关联 tab 调 comments/watchers/activity/runs/relations；原有插件槽改为 `ConsoleExtensionSlot`。
- 右栏权限/审核卡、时间线和插件槽使用真实任务/活动/审核数据和 slot；弹窗/抽屉保留在原位置。

- [x] **Step 5: 清理所有旧取数方式并跑组件测试**

删除本批组件中的 `defaultFetcher`、`fetch`、`/api/` 字符串和任何组件内固定业务数组；删除预期 `isMock` 逻辑。组件测试通过注入测试 fetcher/HttpAdapter 提供响应，不 mock `prototype-api` 模块；工作台、项目和任务页的完整交互由 Playwright E2E 覆盖。

Run:
```bash
pnpm --filter @celerova/console test -- workspace project task
pnpm --filter @celerova/console typecheck
rg -n "fetch\\(|/api/|prototype-api|fixture|isMock|defaultFetcher" packages/console/src/clients/workspace packages/console/src/clients/project packages/console/src/clients/task
```
Expected: 测试和类型检查通过，最后一次搜索无结果。

### Task 12: 迁移里程碑、消息、成员、设置和主题页

**Files:**
- Create: `packages/console/src/clients/milestone/components/`
- Create: `packages/console/src/clients/notification/components/`
- Create: `packages/console/src/clients/member/components/`
- Create: `packages/console/src/clients/settings/components/`
- Create: `packages/console/src/clients/appearance/components/`
- 迁入 `MilestonesView.tsx`
- 迁入 `NotificationCenterView.tsx`
- 迁入 `MembersView.tsx`
- 迁入 `TaskSettingsView.tsx`、`TaskFieldsSettings.tsx`、`StatusSchemeDesigner.tsx`、`FieldAccessMatrix.tsx`、`LabelDictionaryCard.tsx`、`FieldDraftEditor.tsx`
- 迁入公共 `DataTableDeleteGuard.tsx` 到 `clients/shared/components/`
- 新建主题设置页组件到 `appearance/components/`
- Create: `packages/console/test/task-settings.test.tsx` 等客户端测试

**Interfaces:**
- Produces 剩余全部页面与设置操作；`/settings/themes` 是可真实保存并应用外观的原型页面，不是静态占位。
- 成员页的“设置”入口继续跳转 `/tasks/settings`，导航页脚继续提供外观、配置中心、个人中心和退出入口。

- [x] **Step 1: 迁移里程碑、消息和成员页**

里程碑页保留列表、新建/编辑、详情抽屉、目标/验收、指标、关联任务、主归属/豁免、完成与归档；所有动作调用 milestone/project/member/task API，汇总从 store 响应读取。

消息页保留五类分类、未读数、未读筛选、已读/未读、稍后处理、偏好面板和相关任务跳转；每项操作调用 notification API 并刷新列表/计数。成员页保留统计、类型筛选、成员名册、刷新和设置入口，成员/角色数据来自 API。

- [x] **Step 2: 迁移配置中心三个分区**

字段与标签分区保留增改、归档、字段类型/选项、标签字典和删除保护；状态方案设计器保留列、状态、流转和保存；字段权限矩阵保留角色/字段/权限选择并保存。使用 field、label、task-type fields 和 member API；状态方案与权限矩阵的当前结构来自页面现有接口形状，不引入真实表结构。

- [x] **Step 3: 实现主题设置页并接入全局 token**

主题设置页读取 `/api/v1/appearance`，提供现有风格的主题、明暗模式、导航外观选择与预览；保存调用 PATCH 后立即把数据写入 CSS 自定义属性和 `document.documentElement` 的 theme 属性，刷新后 GET 恢复当前进程保存值。只修改 Portal token 系统，不复制 Pactor 皮肤或再建一套色板。

- [x] **Step 4: 清理旧取数并验证本批页面**

把这批组件中所有直接 URL、`defaultFetcher`、旧 `/api/settings/appearance`、`/api/themes` 和组件内假数据替换为契约 API。组件测试覆盖配置中心字段/标签/状态方案/权限加载、保存和错误重试；里程碑、消息、成员和主题页的增删改、持久化与刷新恢复由 Playwright E2E 覆盖。

Run:
```bash
pnpm --filter @celerova/console test -- milestone notification member settings appearance
pnpm --filter @celerova/console typecheck
rg -n "fetch\\(|/api/|next/navigation|prototype-api|fixture|isMock|defaultFetcher" packages/console/src/clients
```
Expected: 测试和类型检查通过，搜索无结果。

### Task 13: 完成全页面交互、异常状态、结构和视觉验收

**Files:**
- Create: `tests/e2e/support/page-manifest.ts`
- Create: `tests/e2e/prototype-pages.spec.ts`
- Create: `tests/e2e/prototype-interactions.spec.ts`
- Create: `tests/e2e/network-and-auth.spec.ts`
- Create: `tests/e2e/extension-slots.spec.ts`
- Create: `tests/visual/visual.spec.ts`
- Create: `tests/visual/visual.spec.ts-snapshots/` 基线
- Create: `tests/unit/page-state.test.ts`
- Modify: 各 feature 组件与 hooks，仅修复验收发现的差异

**Interfaces:**
- Produces 全部页面、状态和主要交互的自动验收；失败指出具体页面区域、请求或持久性缺陷。
- 网络断言确认浏览器业务数据请求带 `/api/v1/` 且只命中预期端点，页面不从静态文件或内嵌 JSON 获取业务假数据。

- [x] **Step 1: 固化页面结构清单**

`page-manifest.ts` 用可见标题、landmark、按钮/页签文案和 URL 查询参数描述每个页面的必需区域，至少覆盖：

- `/login` 品牌说明、登录表单、错误和提交态。
- `/workspace` 顶部条、左导航、中间页签/筛选/任务表/项目摘要、右侧 AI 与计划预览。
- `/projects` 范围切换、概览/列表/泳道/甘特/日历、项目分区、详情弹窗和计划预览。
- `/tasks/board` 保存视图/筛选、看板/列表/Agent、自定义字段、任务详情和 `?taskId=`。
- `/tasks/detail` 三栏、左右插件槽、状态/进度/属性、子任务、审核、协作、运行记录、关联、活动时间线。
- `/milestones` 列表、指标、详情抽屉、编辑、关联任务和归档。
- `/messages` 五类、未读、已读/稍后处理、偏好和相关任务跳转。
- `/members` 统计、类型筛选、名册、刷新和设置入口。
- `/tasks/settings` 字段与标签、状态方案、字段权限及跳转。
- `/settings/themes` 主题/模式/导航预览与保存。

页面清单同时列出隐藏路由直达方式，不用点菜单才能进入 `/tasks/detail?taskId=...`。

- [x] **Step 2: 覆盖所有真实写操作和关键状态**

端到端按页面逐项执行创建/更新/删除、拖拽/状态命令、评论/关注/关联、审核/artifact、run 生命周期、里程碑关联/归档、消息已读/稍后处理/偏好、字段/标签/状态/权限保存、主题保存。每个写后刷新页面断言结果仍在当前进程；重启服务断言恢复固定 seed。

异常状态通过真实条件覆盖：400 由空标题等不合法契约输入触发，409 由旧版本触发，404 用不存在任务深链，403 用受限固定用户，空列表用 `proj-empty` 空项目，禁用操作由真实资源授权返回；确认页面保留原结构并给出可恢复路径。

- [x] **Step 3: 验证网络、认证和会话**

Playwright 记录所有业务请求并断言：

- 数据来自 `/api/v1/**`；`/api/sitemap`、`/api/pages/**` 由 Comlino 提供；没有 `/api/runtime/**`、旧应用地址、`/api/tasks/query` 或 `/api/tasks/commands`。
- 未登录访问 `/workspace` 转向 `/login`，登录后回工作台；登出清会话、Query cache 并回登录页。
- 不安全的写请求带最新 CSRF；受限用户请求 403，不看到未授权数据。
- 刷新只重新请求当前页面所需 API；筛选、视图、分页、`taskId` 从 URL 恢复。

- [x] **Step 4: 建立固定条件下的视觉基线**

固定服务端口、seed、视口 1440×900、`zh-CN`、`Asia/Shanghai`、light 主题、固定页面时间和动画禁用。为所有一级页面、任务详情、项目弹窗、里程碑抽屉、设置分区和消息偏好生成截图；截图只由假数据端点驱动。检查信息密度、三栏布局、导航位置、弹窗层级、对比度和焦点可见性，视觉差异通过调整迁移实现解决，不更新基线掩盖结构丢失。

- [x] **Step 5: 运行页面验收**

Run:
```bash
pnpm build
pnpm test:e2e
pnpm test:visual
```
Expected: 全部 E2E 通过；截图对比通过；所有路由和页内结构可从导航或真实入口进入；不存在“仅示意一个页面”的替代。

---

## Phase 5：独立插件扩展能力

### Task 14: 固化插件工程约定、构建装配和本地目录工作流

**Files:**
- Create: `docs/extension-authoring.md`
- Modify: `README.md` 的插件章节
- Create: `tests/architecture/extensions.test.ts`
- Modify: `scripts/check-boundaries.mjs`
- Modify: `pnpm-workspace.yaml` 保留 `plugins/*`

**Interfaces:**
- Produces 可重复的插件作者流程：独立工程有 `extension.yaml`、`package.json`，按能力创建 `pactor.module.json`、`src/contracts`、`src/server`、`src/clients`、`src/pages`；本地可放 `plugins/<name>/`，外部仓库使用同一结构；带前端的插件把 `pactor module build` 输出组装到 `dist/frontend/`，并以合法的 `path: ./dist/frontend` 交付自包含模块。
- 安装步骤只操作 Comlino 的 `extensions/`、desired config 和 lock，不在 Portal 源码里生成插件 import。

- [x] **Step 1: 写明插件交付边界**

文档用完整示例列出三种形态：

- 后端插件：仅有 `extension.yaml`、`package.json`、`src/server/`，对外 API 时加 `src/contracts/`，资源时加 `resource-catalog.yaml` 与消息。
- 前端插件：无后端时不能伪造资源注册；需要资源授权则改为全栈插件或依赖提供资源的后端扩展。DSL 页面可没有 client bundle；React 页面需要 `src/clients`。
- 全栈插件：契约、Cordis 组件/端点、Pactor 页面与客户端贡献由同一 extension id/version 交付；client/server 只通过公开契约通信。

有前端的插件先在插件根执行 `pactor module build` 生成根目录的 `dist-module/` 和 `dist-module/manifest.json`。随后由插件自己的构建脚本组装 `dist/frontend/`：复制模块元数据生成 `dist/frontend/package.json`，生成 `dist/frontend/pactor.module.json`（`yamlRoot: "dist-module/dsl"`、`sitemap: "sitemap.yaml"`，有客户端时 `clientEntry: "dist-module/client/index.js"`，纯 DSL 时省略），并把根 `dist-module/` 复制到 `dist/frontend/dist-module/`。暂存清单指向编译产物，因为 `comlino extension validate` 会相对 `frontend.modules[].path` 检查 `pactor.module.json`、`yamlRoot`/sitemap 和 `clientEntry` 是否存在；插件根 `pactor.module.json` 继续只服务 `pactor module build`。Comlino 的 path 解析会把导出路径拼在模块根的 `dist-module/` 下，因此暂存包写 `./client` → `./client/index.js`、存在样式时写 `./styles.css` → `./client/index.css`，不把 `./dist-module/...` 再写一遍；插件根 `package.json` 仍保留 Pactor 构建需要的 `./manifest` → `./dist-module/manifest.json`、`./client` → `./dist-module/client/index.js` 和实际存在的 `./styles.css`。`extension.yaml.frontend.modules` 声明同一扩展/module id、`targets: [portal]` 和 `path: ./dist/frontend`，不能写 schema 会拒绝的 `./`，也不能引用制品外路径。`dist/frontend/` 是可清理重建的制品暂存目录，不进入 workspace 依赖；Comlino 的 path 模块发现直接从已安装制品读取该目录，因此不需要把插件加入 Portal 的 `package.json`、`node_modules` 或源码 import。`plugins/*` 只用于本地开发和打包。

文档给出准确的本地构建和安装顺序：`pactor module build`（有客户端时）→ `comlino extension validate <dir>` → `comlino extension pack <dir> --format tgz` → `comlino extension install <tgz> --target portal` → `extension plan` → `extension apply` → 重建 Portal。安装只有前端页面的插件后必须重建 Portal；停用/卸载后页面、菜单入口和端点一起失效。

- [x] **Step 2: 添加静态扩展边界检查**

`extensions.test.ts` 和脚本断言：

- `packages/` 下不存在具体业务插件或 `packages/extensions`。
- `apps/*`、`packages/*` 的依赖中没有 `tests/fixtures/*` 或 `plugins/*`。
- `config/extensions.portal.yaml` 中的插件来自安装制品，不由 workspace 源码路径直接加载。
- 功能插件的 `extension.yaml.frontend.modules` 使用 `path` 自包含模式，路径必须是带实际路径段的 `./...`（本项目统一为 `./dist/frontend`），且暂存目录同时存在 `package.json`、指向编译产物的 `pactor.module.json` 与 `dist-module/`，安装制品内保留 `package.json` 与 `dist-module/`；只有宿主直接维护的 `@celerova/console` 使用 `package` 模式，且核心共享 peer 由宿主统一解析。
- 客户端贡献 slot 名称只用公开命名约定，不 import `console/src/**` 或另一个扩展源码。
- `extensions/` 和 `.data/` 被 git 忽略；插件产物不进入 `packages/`。

- [x] **Step 3: 验证基础工程不依赖插件目录**

在 `plugins/` 仅含 README.md、且 `packages/core` 与 `packages/console/src/server` 仅为结构占位时执行：
```bash
pnpm install
pnpm build
pnpm test
```
Expected: 基础原型正常构建、测试和启动；`plugins/README.md` 存在但没有假插件或示例扩展，`packages/core` 与 `packages/console/src/server` 只有 README/.gitkeep 占位且不包含可执行源码，Portal 不依赖任何具体插件。

### Task 15: 用全栈测试夹具验证安装、启停和卸载生命周期

**Files:**
- Create: `tests/fixtures/plugin-probe/package.json`
- Create: `tests/fixtures/plugin-probe/extension.yaml`
- Create: `tests/fixtures/plugin-probe/pactor.module.json`
- Create: `tests/fixtures/plugin-probe/resource-catalog.yaml`
- Create: `tests/fixtures/plugin-probe/src/contracts/probe/{contract.ts,probe-item.schema.ts,list-probe-items.contract.ts,create-probe-item.contract.ts,index.ts}`
- Create: `tests/fixtures/plugin-probe/src/server/{contributions.ts,component.ts}`
- Create: `tests/fixtures/plugin-probe/src/server/probe/{endpoint/{list-probe-items.endpoint.ts,create-probe-item.endpoint.ts,register-probe-endpoints.ts,register-probe-route.ts},mock/{probe-item.fixture.ts,probe-item.store.ts},index.ts}`
- Create: `tests/fixtures/plugin-probe/src/pages/{sitemap.yaml,probe/overview.page.yaml,probe/settings.page.yaml}`
- Create: `tests/fixtures/plugin-probe/src/clients/{index.tsx,probe/components/ProbeOverview.tsx,probe/components/ProbeSettings.tsx,probe/components/TaskDetailProbeSlot.tsx,probe/styles.css}`
- Create: `tests/fixtures/plugin-probe/resources/i18n/{en-US.json,zh-CN.json}`
- Create: `tests/fixtures/plugin-probe/scripts/stage-frontend.mjs`
- Create: `tests/fixtures/plugin-probe/tsconfig.client.json`
- Create: `tests/fixtures/plugin-probe/tsconfig.server.json`
- Create: `tests/extensions/plugin-lifecycle.test.ts`
- Create: `tests/extensions/plugin-host.ts`
- Create: `scripts/test-plugin-lifecycle.mjs`

**Interfaces:**
- Produces 一个不从属于基础产品的独立扩展：自有公开契约、Cordis 组件/端点、内存 Store、React 页面、纯 DSL 页面和一个任务详情 slot 贡献。
- 生命周期测试在临时 host root 中运行，避免污染主工程的 `extensions/`、config 和 lock。

- [x] **Step 1: 建立测试夹具扩展**

扩展 id 为 `test.celerova.probe`，Pactor module id 同值，basePath `/probe`。它拥有 `test.celerova.probe:view` 与 `test.celerova.probe:write` 资源，端点 `GET/POST /api/v1/probe-items` 使用自己的契约和 Store。React 页面显示列表并在创建后更新；DSL 页面通过自己的 `dataSources` 请求同一端点并展示条目与能力说明；slot 组件注册名 `celerova.slot.task-detail.sidebar.test.celerova.probe`，显示一条扩展侧栏卡片。

- [x] **Step 2: 建立隔离的安装与宿主测试**

`plugin-host.ts` 在 `mkdtemp` 临时目录建立测试宿主配置、空 extensions store、desired/lock 和 Portal 构建配置，并把 Vite 模块发现的 `extensionsFile` / `storeRoot` 指向临时位置；夹具扩展清单使用 `path: ./dist/frontend`，`stage-frontend.mjs` 把 Pactor 构建产物组装成制品内自包含模块，不修改主仓库，也不把夹具包加入临时宿主的 `package.json` 或 `node_modules`。测试顺序严格为：

1. `pactor module build`、执行 `stage-frontend.mjs` 生成 `dist/frontend/package.json`、指向编译产物的 `dist/frontend/pactor.module.json` 与 `dist/frontend/dist-module/`，再构建服务端。
2. `comlino extension validate tests/fixtures/plugin-probe`。
3. `comlino extension pack ... --format tgz` 生成包含 `dist/frontend/` 的制品。
4. `extension install`、`extension plan`、`extension apply` 写入临时 store/lock。
5. 临时 config 启用扩展，构建临时 Portal bundle，并断言客户端入口实际来自制品内的 `dist/frontend/dist-module/client/index.js`。
6. 启动临时 Portal，验证 `/api/v1/probe-items`、扩展 React 页面、DSL 页面、菜单项和任务详情 slot 都出现。
7. 对基础产品其它页面和 API 做回归，确认不受影响。
8. 停用扩展并重建，验证扩展菜单、页面路由、slot 和端点消失，基础产品仍正常。
9. 卸载制品并重建，验证 lock 与临时 store 不再引用该扩展。

- [x] **Step 3: 验证通过修改声明接入，不改基础实现**

在测试前后记录 `apps/portal/src/**`、`packages/console/src/**`、`packages/contracts/src/**`、`packages/prototype-api/src/**` 的文件摘要；安装/启用/停用/卸载过程中这些源文件摘要保持不变。扩展页面只通过 `config/extensions.portal.yaml`、应用 `sitemap.yaml` 的导航声明和框架 lock 接入。

Run:
```bash
pnpm exec tsx scripts/test-plugin-lifecycle.mjs
pnpm exec vitest run tests/extensions/plugin-lifecycle.test.ts tests/architecture/extensions.test.ts
```
Expected: 生命周期全流程通过；基础源码摘要不变；扩展安装和卸载后运行态贡献一致增删。

---

## Phase 6：旧栈清理与最终验证

### Task 16: 一次删除旧运行框架、旧包、旧测试和旧构建配置

**Files:**
- Delete: `next.config.ts`
- Delete: `apps/web-shell/`
- Delete: `packages/task-app/`
- Delete: `packages/task-core/`
- Delete: `src/`
- Delete: 旧 `tests/` 下全部 SQLite、Next 路由和旧 store 测试：`api-handlers.test.ts`、`bot-*`、`capabilities-and-context-routes.test.ts`、`claim-next-routes.test.ts`、`collaboration-*`、`domain-services.test.ts`、`field-*`、`label-*`、`migrations-and-organization.test.ts`、`milestone-*`、`navigation-routes.test.ts`、`notification-*`、`presets-and-field-slots.test.ts`、`project-members-route.test.ts`、`relation-*`、`review-*`、`run-*`、`saved-query-*`、`session-actor-routes.test.ts`、`smoke.test.ts`、`sqlite-transaction.test.ts`、`task-crud-handlers.test.ts`、`v1-routes.test.ts`、`workspace-*`
- Delete: `presets/`
- Delete: `public/` 中 Next 模板 SVG 和旧 favicon
- Delete: `scripts/init-demo-data.mjs`
- Delete: `scripts/seed-demo-data.mjs`
- Delete: `scripts/local-package-aliases.mjs`
- Delete: `scripts/sync-local-tsconfig-paths.mjs`
- Delete: `scripts/sync-pro-tgz.mjs`
- Modify: `pnpm-workspace.yaml`
- Modify: `package.json`
- Modify: `pnpm-lock.yaml`
- Modify: `.gitignore`
- Modify: `AGENTS.md`
- Modify: `README.md`
- Modify: 必要时更新 `PRODUCT.md`、`DESIGN.md`

**Interfaces:**
- Produces 仅含目标工程结构的最终仓库；旧目录、旧运行配置、旧脚本和旧生成规则全部消失。
- 保留 `docs/task-factor-refactoring-design.md`、`docs/extension-authoring.md`、`docs/superpowers/plans/2027-01-01-task-factor-refactoring.md`、`LICENSE`、`PRODUCT.md`、`DESIGN.md`、`.impeccable/design.json`；删除 2026 年旧架构计划、旧规格文档、旧运行调试产物（`.playwright-cli/`、`.tmp/`、`test-results/`）。

- [x] **Step 1: 删除旧源码和运行时**

执行精确删除：
```bash
rm -rf apps/web-shell packages/task-app packages/task-core src presets public
rm -f next.config.ts
rm -f scripts/init-demo-data.mjs scripts/seed-demo-data.mjs
rm -f scripts/local-package-aliases.mjs scripts/sync-local-tsconfig-paths.mjs scripts/sync-pro-tgz.mjs
find tests -maxdepth 1 -type f -name '*.test.ts' -delete
```

`find` 只删除 `tests/` 根目录下的旧后端测试文件；保留并扩展本计划创建的子目录 `tests/architecture`、`tests/contracts`、`tests/e2e`、`tests/visual`、`tests/fixtures`、`tests/extensions`、`tests/unit`。不得删除新测试或 `tests/fixtures/plugin-probe`。

- [x] **Step 2: 恢复最终 workspace 和清理配置**

把 `pnpm-workspace.yaml` 改为：

```yaml
packages:
  - apps/*
  - packages/*
  - plugins/*
```

确认根 `package.json` 没有 `postinstall`、旧 seed/sync 脚本、Next/Next ESLint/Tailwind/React-tailwind/旧 Pactor Shell/`task-core` 直接依赖；删除仅旧栈使用的 `pnpm.overrides`。把根 `lint` 命令从迁移期目录清单改为 `eslint . && node scripts/check-boundaries.mjs`。`.gitignore` 删除 `.next/`、`vendor-pro/`、`apps/web-shell/**`、`packages/task-app/**` 等旧路径规则，只保留目标产物、控制面 `.data/`、`extensions/`、环境和测试输出。执行 `pnpm install` 重新生成 lock 并确认 `next`、`next-intl`、`@celerova/task-core`、`@celerova/task-app` 等旧业务依赖不在 lock 中；`better-sqlite3` 只允许作为 `@comlino/core → @mikro-orm/sqlite` 的控制面传递依赖存在，任何 workspace manifest 都不得直接声明它作为业务持久化依赖。

`README.md` 只写目标运行方式：Node/pnpm 前提、`pnpm install`、`pnpm dev`、原型账号、页面路由、Mock 数据行为和内存 Store 重启复位语义、`pnpm build/typecheck/lint/test/test:e2e/test:visual/check`、目录职责、插件放在 `plugins/<name>/` 的流程以及设计文档链接。移除 Next、SQLite 业务实现、旧 Pactor Shell、postinstall、3000 端口双应用等过期说明。

`AGENTS.md` 删除 Next 自动段落，改为当前工程必须遵守的事实：整体开发框架、前端 React/Pactor/Vite 规范、后端 Comlino/Cordis/Mock 规范、目标模块位置、目录占位策略、不能跨层 import、Mock 只能位于 `prototype-api`/扩展 server、插件不进入 `packages/`、文档/测试查询入口、不创建业务数据库、页面通过契约请求 API，以及使用 `ego-browser` 完成真实浏览器端到端验证。不能写入与本计划相反的“保留旧路径兼容”等内容。

- [x] **Step 3: 添加并运行旧栈不残留门禁**

`tests/architecture/workspace.test.ts` 增加最终结构断言：
```ts
for (const removed of [
  'next.config.ts',
  'apps/web-shell',
  'packages/task-app',
  'packages/task-core',
  'packages/extensions',
  'src',
  'presets',
  'public'
]) {
  expect(existsSync(resolve(root, removed))).toBe(false)
}

for (const placeholder of ['plugins', 'packages/core', 'packages/console/src/server']) {
  expect(existsSync(resolve(root, placeholder))).toBe(true)
}
```

Run:
```bash
pnpm install
pnpm exec vitest run tests/architecture
rg -n "from ['\\\"]next/|from ['\\\"]next['\\\"]|@celerova/task-(app|core)|apps/web-shell" apps packages config scripts tests/architecture package.json pnpm-workspace.yaml
! rg -n '"better-sqlite3"|"next"|"next-intl"|"@celerova/task-(app|core)"' package.json apps/*/package.json packages/*/package.json pnpm-workspace.yaml
! rg -n '^  (next|next-intl|@celerova/task-(app|core))@' pnpm-lock.yaml
test ! -e next.config.ts
test ! -e apps/web-shell
test ! -e packages/task-app
test ! -e packages/task-core
test ! -e src
test -d packages/core
test -d packages/console/src/server
test -d plugins
```
Expected: 测试与所有 `test -d` 通过；运行时源码没有旧框架导入或旧应用路径，所有 workspace manifest 没有旧业务依赖；`pnpm-lock.yaml` 不含 `next`、`next-intl`、`@celerova/task-app`、`@celerova/task-core`。`innospots-web-shell@3` 是合法的 Pactor Module 协议标识，`better-sqlite3` 只作为 `@comlino/core → @mikro-orm/sqlite` 的控制面传递依赖存在，两者都不代表旧应用或 Celerova 业务数据库。`packages/core`、`packages/console/src/server` 只含 README/.gitkeep 占位，不含可执行源码，不作为 workspace 包运行。

- [x] **Step 4: 检查旧制品和忽略目录**

Run:
```bash
git ls-files extensions .data | cat
find extensions .data -mindepth 1 -maxdepth 2 2>/dev/null | head -30
```
Expected: `git ls-files` 无输出；`.data/`、`extensions/` 中只有运行/测试生成的本地状态且被忽略，不包含手工放进源码树的旧 SQLite 文件、旧数据库、旧应用包或插件源码。

### Task 17: 从干净状态完成全套验证并交付目标原型

**Files:**
- Verify only；不新增架构文件。若验证发现缺陷，只修改所属目标模块并重新运行受影响测试，不改回旧结构。

**Interfaces:**
- Produces 可启动、可预览、可交互、可扩展且无旧栈残留的最终状态；所有外部命令以实际退出码和输出为准，不以口头判断代替。

- [x] **Step 1: 执行安装、构建和静态门禁**

Run:
```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm check
```
Expected: 全部退出码为 0；`pnpm check` 包含契约清单唯一性、边界/深引用/客户端服务端隔离、类型和单元测试，任一缺失端点或非法依赖使命令失败。

- [x] **Step 2: 从干净状态启动并验证入口与数据链路**

Run:
```bash
pnpm dev
```
在另一个终端验证：

```bash
curl -fsS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/login
curl -fsS http://127.0.0.1:3000/api/sitemap
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:3000/api/v1/tasks
```

Expected: `/login` 返回 200；匿名 `/api/sitemap` 只暴露公共壳页面，浏览器登录后重新获取 `/api/sitemap` 才包含当前启用的模块页面，登录后 `GET /api/pages/celerova.console:workspace` 返回 200；未登录访问 `/api/v1/tasks` 返回 401，被 Guard 拒绝而不是跳过认证。通过浏览器登录后，每个页面请求都命中 `/api/v1/**` 并由 `prototype-api` 响应；`/api/runtime/**` 不出现。

- [x] **Step 3: 执行全部产品、网络和视觉验收**

Run:
```bash
pnpm test:e2e
pnpm test:visual
pnpm exec vitest run tests/extensions/plugin-lifecycle.test.ts tests/architecture/extensions.test.ts
```
Expected:

- 全部一级页面、任务详情深链、项目弹窗、里程碑抽屉、设置分区和主题页可打开。
- 页面结构与设计基线表对应，三栏/五视图/三栏详情/五类消息/三分区设置没有删减或静态占位。
- 业务数据只经 `/api/**` 请求；创建、编辑、拖拽、评论、关联、审核、运行、通知、设置和主题写后刷新仍可见，重启服务恢复固定 seed。
- 加载、空、400、404、409、403、能力和依赖不可用状态都有真实触发路径。
- 固定截图对比通过；键盘导航、焦点、表单标签、禁用态和明暗主题检查通过。
- 测试夹具扩展完成 `validate → pack → install → plan → apply → 启用 → 停用 → 卸载`，其页面、DSL 页面、api、菜单、slot 随启停增删；基础源码未被修改；基础 Portal 在扩展卸载后继续工作。
- Agent 真实浏览器验收使用 `ego-browser` 技能打开开发宿主，完成登录、逐页交互和 `/api/v1/**` 请求检查，结束后关闭浏览器空间并停止服务。

- [x] **Step 4: 完成最终残留检查和交付说明**

Run:
```bash
rg -n "fetch\\(|isMock|prototype-api|fixture|from ['\\\"]next" packages/console/src apps/portal/src/web --glob '!**/host/http-adapter.ts'
rg -n "fetch\\(" apps/portal/src/web
rg -n "@celerova/(task-app|task-core)|next/config|/api/runtime/" apps packages config scripts package.json pnpm-lock.yaml 2>/dev/null || true
! rg -n "better-sqlite3" package.json apps/*/package.json packages/*/package.json
git status --short
```
Expected:

- 第一条搜索排除唯一允许的宿主传输边界后，对 `fetch(`、`isMock`、`prototype-api`、`fixture`、`next` 无结果；第二条搜索的唯一命中是 `apps/portal/src/web/host/http-adapter.ts` 中的 `fetch(`，证明浏览器业务数据访问全部经宿主 `HttpAdapter`/ConsoleApi。
- 第三条搜索对旧业务依赖、旧 runtime 路由无结果；第四条确认没有 workspace manifest 直接声明 `better-sqlite3`，它只能作为 Comlino 控制面的传递依赖出现在 lockfile，后端框架控制面配置中不出现 Celerova 业务表。
- `git status --short` 只显示计划内新增/修改的源码、配置、文档和测试；没有误加 `extensions/`、`.data/`、`node_modules/`、截图临时文件或旧数据库。
- 最终交付说明列出启动命令、访问地址、已恢复页面、Mock 数据刷新/重启行为、插件安装命令、已删除旧结构和通过的命令结果；不声称已经实现真实后端或 `@celerova/core`。

## 最终完成定义

只有以下条件同时成立才视为完成：

1. `pnpm dev` 一条命令启动完整产品原型，所有路由此 Portal 提供。
2. 页面结构完整保留，所有业务数据来自 Mock endpoint；客户端没有 fixture、Mock 分支和旧框架依赖。
3. 契约覆盖清单中的全部操作，`prototype-api` 一一实现并保持写后一致、刷新保留、重启恢复 seed。
4. 插件扩展以独立制品完成安装、启用、停用和卸载，基础 Portal 不依赖任何具体插件。
5. Next.js、`web-shell`、`task-app`、`task-core`、旧 `src`、旧 SQLite 测试/seed/脚本和旧构建配置全部删除。
6. `packages/core`、`packages/console/src/server` 及其余目标目录以 README/.gitkeep 占位完整存在，但当前不含可执行源码、`package.json`（`core`）、业务数据库或迁移；正式阶段可在保持同一契约下替换提供者。
7. `pnpm check`、`pnpm test:e2e`、`pnpm test:visual` 和插件生命周期测试全部通过。
