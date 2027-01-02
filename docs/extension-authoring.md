# Celerova 功能扩展开发指南

本文说明如何开发一个可独立构建、安装、启用、停用和卸载的 Celerova 功能扩展。完整可运行参考实现位于 [`tests/fixtures/plugin-probe/`](../tests/fixtures/plugin-probe/)。

## 1. 扩展边界

功能扩展是独立插件工程，不是主仓库 `packages/` 下的业务子包。

- 本地开发时可以放在 `plugins/<name>/`，由根 `pnpm-workspace.yaml` 的 `plugins/*` 规则发现。
- 也可以放在外部独立仓库，并保持相同的 manifest、目录和导出约定。
- 打包后的 `.tgz` 由 Comlino 安装到宿主根目录的 `extensions/`。宿主运行时不从 `plugins/` 源码路径加载扩展。
- `plugins/*` 进入 workspace 只服务本地依赖解析、测试、构建和打包，不建立基础产品对插件的编译依赖。
- 基础 Portal、`@celerova/console`、`@celerova/prototype-api` 和未来的 `@celerova/core` 不得 import 具体插件。

扩展可以有以下形态：

| 形态 | 必需内容 | 可选内容 |
|---|---|---|
| 仅后端 | `extension.yaml`、`package.json`、`src/server/` | 对外 API 时增加 `src/contracts/`；声明资源时增加 `resource-catalog.yaml` 与 `resources/i18n/` |
| 仅前端 | `extension.yaml`、`package.json`、`pactor.module.json`、`src/pages/sitemap.yaml` | 原生 React 或自定义贡献时增加 `src/clients/`；调用 API 时依赖公开契约 |
| 全栈 | 同时具备以上后端与前端内容 | 契约、内存 Store、端点、React 页面、DSL 页面、slot 和资源 |

## 2. 标准目录

单个插件的可选能力目录只在有对应能力时创建，不添加空模块或占位入口。仓库级正式后端结构骨架（`packages/core`、`packages/console/src/server`）的 README/.gitkeep 占位规则由 `docs/task-factor-refactoring-design.md` 规定。

```text
plugins/<name>/
├── extension.yaml
├── package.json
├── pactor.module.json                  # 有 Pactor 前端时
├── resource-catalog.yaml               # 声明本扩展资源时
├── resources/i18n/                     # 需要资源标签或消息翻译时
├── public/                             # 有前端静态资源时
├── scripts/
│   └── stage-frontend.mjs              # 有自包含前端时，参考 fixture
├── src/
│   ├── contracts/
│   │   └── <feature>/
│   │       ├── <entity>.schema.ts
│   │       ├── contract.ts             # 可选：纯契约定义工具
│   │       ├── <action>-<feature>.contract.ts
│   │       └── index.ts
│   ├── server/
│   │   ├── contributions.ts
│   │   ├── component.ts
│   │   └── <feature>/
│   │       ├── endpoint/
│   │       │   ├── <action>-<feature>.endpoint.ts
│   │       │   ├── register-<feature>-endpoints.ts
│   │       │   └── register-<feature>-route.ts   # 可选：本扩展契约绑定工具
│   │       ├── mock/
│   │       │   ├── <entity>.fixture.ts
│   │       │   └── <entity>.store.ts
│   │       └── index.ts
│   ├── clients/
│   │   ├── index.tsx
│   │   └── <feature>/
│   │       ├── components/
│   │       ├── api/
│   │       ├── models/
│   │       ├── hooks/
│   │       ├── <feature>.messages.ts
│   │       └── styles.css
│   └── pages/
│       ├── sitemap.yaml
│       └── <feature>/
│           └── <page>.page.yaml
└── test/
```

命名约定：

- 固定集合目录使用复数：`contracts/`、`clients/`、`pages/`、`resources/`。
- feature、schema、endpoint、store、fixture 与实现文件使用单数 kebab-case。
- React 组件使用 PascalCase；一个组件一个文件。
- resource code 使用 `<extension-id>.<entity>:<action>`，例如 `test.celerova.probe:view`。

## 3. 扩展清单

### 3.1 `extension.yaml`

全栈扩展示例：

```yaml
schemaVersion: '1.0'
id: test.celerova.probe
name: Celerova Probe Extension
version: 0.1.0
description: 独立全栈插件示例
publisher: celerova-test
license: MIT
category: fullstack
targets:
  - portal
compatibility:
  comlino: ^0.5.0
  cordis: '>=4.0.0-rc.0'
  pactor: ^1.82.0
  databases:
    - sqlite
dependencies:
  extensions: {}
  optionalExtensions: {}
backend:
  contributions: ./dist/server/contributions.js
  components:
    portal: ./dist/server/component.js
frontend:
  modules:
    - id: test.celerova.probe
      path: ./dist/frontend
      targets:
        - portal
lifecycle:
  activation: restart
  preserveData: true
```

要求：

- `id`、Pactor module id、前端模块 id 保持一致。
- 只有后端时省略 `frontend`；只有前端时省略 `backend`。
- 前端模块必须使用 `path: ./dist/frontend` 自包含交付，不能使用宿主的 `package:` 发现模式。
- `databases` 中的 `sqlite` 在当前原型中属于 Comlino 控制面兼容声明，不代表扩展可以创建业务表。当前阶段禁止增加 `migrations/` 和真实持久化。

### 3.2 `pactor.module.json`

源码工程的 manifest 使用源码路径：

```json
{
  "id": "test.celerova.probe",
  "name": "Celerova Probe Extension",
  "basePath": "/probe",
  "yamlRoot": "src/pages",
  "sitemap": "sitemap.yaml",
  "clientEntry": "src/clients/index.tsx",
  "actions": [],
  "target": "innospots-web-shell@3",
  "access": { "default": "authenticated" },
  "tailwind": { "enabled": false }
}
```

- `src/pages/sitemap.yaml` 声明扩展自己的页面路由。菜单属于应用外壳，不在这里声明。
- 每个独立页面都有一个最小 `.page.yaml`，声明 `page.id`、标题、访问策略和页面组件或 DSL 内容。
- 纯 DSL 模块可以没有 `src/clients`、`clientEntry` 与 `./client` 导出。
- `target` 是 Pactor Module 协议值，不是宿主应用目录名。

## 4. 契约设计

扩展对外提供 API 时，在扩展自己的 `src/contracts` 定义契约，并通过 `package.json.exports` 公开。不要把扩展 API 放进 `@celerova/contracts`。

每个操作一个契约文件，只定义一个 HTTP 操作：

```ts
export const CreateProbeItemContract = defineProbeContract<
  Record<string, never>,
  Record<string, never>,
  CreateProbeItemBody,
  CreateProbeItemResponse
>({
  operationId: 'test.celerova.probe.create-item',
  feature: 'probe',
  method: 'POST',
  path: '/api/v1/probe-items',
  summary: '创建探针条目',
  access: {
    type: 'resource',
    resource: PROBE_WRITE_RESOURCE,
    scope: 'workspace',
  },
  dataScope: { require: 'workspace' },
  request: { body: CreateProbeItemBodyJsonSchema },
  response: CreateProbeItemResponseJsonSchema,
  errors: ['VALIDATION_FAILED', 'FORBIDDEN'],
  successStatus: 201,
})
```

契约必须包含：

- 稳定的 `operationId`、HTTP 方法与 `/api/v1/**` 路径。
- 请求 params/query/body 与响应 JSON Schema。
- 对应的 TypeScript 静态类型。
- 显式 `access` 策略和 `dataScope`。
- 资源码与错误集合。

契约是描述值、schema 和类型，不是基类。消息端、原型端和未来正式端都引用同一个契约对象，不允许各自复制路径或 DTO。

## 5. 后端实现

### 5.1 Cordis 组件

`src/server/component.ts` 是扩展后端入口：

```ts
import type { Context } from 'cordis'
import type { ApiRegistry } from '@comlino/service'
import { ProbeItemStore, registerProbeEndpoints } from './probe/index.js'

export default function component(context: Context): void {
  const api = context.get('api') as ApiRegistry
  registerProbeEndpoints(api, new ProbeItemStore())
}

component.inject = ['api']
```

`extension.yaml.backend.components.portal` 指向构建后的 `./dist/server/component.js`。

### 5.2 资源与消息声明

`src/server/contributions.ts` 在启动前声明资源和消息：

```ts
export function contribute(registrar: ContributionRegistrar): void {
  registrar.messages('test.celerova.probe', './resources/i18n')
  registrar.resources([
    {
      code: PROBE_VIEW_RESOURCE,
      labelKey: 'test.celerova.probe.view',
      scope: 'workspace',
      targets: ['portal'],
    },
  ])
}
```

`resource-catalog.yaml` 只提供资源的展示分组；真正生效的授权资源来自 `registrar.resources(...)`，两端必须一致。只有前端的扩展不能伪造后端资源声明。

### 5.3 Store、fixture 与端点

原型阶段扩展自持内存 Store：

```ts
export class ProbeItemStore {
  private readonly items: ProbeItem[] = PROBE_ITEM_FIXTURE.map((item) => ({ ...item }))

  list(): ProbeItem[] {
    return this.items.map((item) => ({ ...item }))
  }

  create(name: string): ProbeItem {
    // 更新本扩展内存状态
  }
}
```

- fixture 是固定、确定性的初始数据，不包含 UI 文案或 React 状态。
- 写端点更新同一个 Store；页面刷新后仍读到修改，宿主进程重启后恢复 fixture。
- 端点一个文件一条路由，只引用扩展公开契约并调用 Store。
- `register-<feature>-endpoints.ts` 只聚合注册，不直接写 handler。
- handler 可以复用本扩展内的通用 `register<Feature>Route` 绑定工具；不要复制契约中的 path、method 或 schema。

`src/server/probe/index.ts` 只做公开出口聚合。

## 6. 前端实现

### 6.1 原生 React 页面

复杂交互以 React 为主线：

```tsx
import {
  CreateProbeItemContract,
  ListProbeItemsContract,
} from '../../../contracts/probe/index.js'

export function ProbeOverview() {
  const renderer = useRendererOptional()
  if (!renderer) throw new Error('ProbeOverview must render inside Pactor')
  const http = renderer.context.http

  const result = await http.request({
    method: ListProbeItemsContract.method,
    url: ListProbeItemsContract.path,
  })

  return <main data-testid="probe-overview">{/* 页面内容 */}</main>
}
```

浏览器端要求：

- 只能使用 Pactor 提供的 `http` 或宿主注入的适配器，不直接调用 `fetch`。
- 不 import `console` 内部、另一个扩展的内部实现、server/Store 或 fixture。
- 不增加 `isMock` 或环境分支。
- 页面与端点只通过公开契约共享类型。

`src/clients/index.tsx` 汇总组件、动作和消息：

```tsx
import './probe/styles.css'
import { ProbeOverview } from './probe/components/ProbeOverview.js'

export const extensions = {
  components: {
    ProbeOverview,
    'celerova.slot.task-detail.sidebar.test.celerova.probe': TaskDetailProbeSlot,
  },
  actions: {},
  messages: {
    'zh-CN': { 'test.celerova.probe.title': '探针扩展' },
  },
}
```

### 6.2 基础页面插槽

扩展通过公开 slot 向基础页面贡献组件，不修改 `console` 源码。可用的公开 slot 名称定义在 `TASK_DETAIL_SLOTS`；扩展组件名使用：

```text
celerova.slot.<area>.<extension-id>
```

例如 `celerova.slot.task-detail.sidebar.test.celerova.probe`。slot 组件的 props 只接收页面对外公布的上下文，不接收基础内部 Store 或闭包。

### 6.3 DSL 页面

标准列表、设置和表单页面可直接使用 Pactor DSL：

```yaml
dsl: '1.0'
page:
  id: settings
  title: 探针 DSL 页面
access:
  type: resource
  resource: test.celerova.probe:view
dataSources:
  items:
    type: http
    autoLoad: true
    request:
      method: GET
      url: /api/v1/probe-items
body:
  type: Page
  props:
    title: 探针 DSL 页面
  children:
    - type: Table
      props:
        rowKey: id
        dataSource: ${data.items.items}
```

DSL 与 React 可以共存在同一个扩展中，但同一页面只保留一种实现。DSL 也必须声明页面访问策略，并调用契约对应的接口路径。

## 7. 前端自包含打包

独立扩展的 React 页面和 DSL 必须随扩展制品安装，不依赖宿主 `node_modules`。构建流程：

```bash
pnpm --filter <plugin-package> build
```

典型 `build` 脚本依次执行：

1. `tsc -p tsconfig.server.json` 构建后端与契约。
2. `pactor module build` 构建 `dist-module/`（manifest、DSL、client bundle、CSS）。
3. `node scripts/stage-frontend.mjs` 生成 `dist/frontend/`。

`dist/frontend/` 必须包含：

```text
dist/frontend/
├── package.json              # path 模式包，exports 指向 ./client 与 ./styles.css
├── pactor.module.json        # yamlRoot: dist-module/dsl，sitemap: sitemap.yaml
└── dist-module/
    ├── manifest.json
    ├── dsl/
    └── client/
```

暂存清单与包包含义：

- `extension.yaml.frontend.modules[].path` 固定为 `./dist/frontend`。
- 暂存 `pactor.module.json` 的 `yamlRoot` 指向编译后的 `dist-module/dsl`。
- 有 React client 时 `clientEntry` 指向 `dist-module/client/index.js`；纯 DSL 模块省略 `clientEntry`。
- 暂存 `package.json` 的 `./client` 映射到 `./client/index.js`，`./styles.css` 映射到 `./client/index.css`；没有样式时省略 CSS 导出。
- 参考实现见 [`tests/fixtures/plugin-probe/scripts/stage-frontend.mjs`](../tests/fixtures/plugin-probe/scripts/stage-frontend.mjs)。

## 8. 本地开发与安装生命周期

### 8.1 本地开发

1. 在 `plugins/<name>/` 创建独立插件工程。
2. 根 `pnpm-workspace.yaml` 已包含 `plugins/*`，执行 `pnpm install` 让 workspace 发现它。
3. 插件可以依赖公开的 `@celerova/contracts`；不能依赖 `@celerova/console`、`@celerova/prototype-api` 或另一个插件的内部路径。
4. 执行插件自己的构建、类型检查和测试。

注意：`pnpm-workspace.yaml` 的发现不会让宿主自动加载插件。Portal 始终从 `extensions/` 的已安装制品装配。

### 8.2 完整生命周期

```bash
# 1. 校验清单、依赖和资源目录
pnpm exec comlino extension validate plugins/<name>

# 2. 打包为 Comlino Extension 制品
pnpm exec comlino extension pack plugins/<name> \
  --format tgz --out .tmp/<name>.tgz

# 3. 安装制品
pnpm exec comlino extension install .tmp/<name>.tgz \
  --format tgz --target portal

# 4. 启用
pnpm exec comlino extension enable <extension-id> --target portal

# 5. 生成并应用部署计划
pnpm exec comlino extension plan --target portal \
  --out .tmp/extensions-plan.json
pnpm exec comlino extension apply .tmp/extensions-plan.json

# 6. 前端产物会在重建 Portal 时装配
pnpm --filter @celerova/portal build
```

执行 `plan` 后，检查 `config/extensions.portal.yaml` 与 `config/extensions.portal.lock.yaml`。`apply` 不负责重启服务或执行迁移；重启宿主后生效。

### 8.3 导航接入

扩展页面要显示在应用侧边栏时，在 `apps/portal/src/server/yaml/sitemap.yaml` 的 `menus` 中增加引用全局 `pageId` 的条目，例如：

```yaml
- id: probe-overview
  type: page
  pageId: 'test.celerova.probe:overview'
  path: /probe/overview
  title: 探针扩展
  resource: test.celerova.probe:view
  order: 80
```

这是一个声明式配置变更，不需要修改 Portal、`console` 或 `core` 的 TypeScript/React 源码。无导航需求的 slot 扩展不需要修改 sitemap。

### 8.4 停用与卸载

```bash
pnpm exec comlino extension disable <extension-id> --target portal
pnpm exec comlino extension plan --target portal --out .tmp/extensions-plan.json
pnpm exec comlino extension apply .tmp/extensions-plan.json
pnpm --filter @celerova/portal build

pnpm exec comlino extension uninstall <extension-id>
```

停用或卸载后，扩展页面、菜单、API、slot 和前端贡献应一并消失，基础 Portal 仍可正常启动。若菜单手工写入应用 sitemap，应同步删除对应导航项。

## 9. 验证清单

新增或修改扩展后至少验证：

- `comlino extension validate` 通过，`package.json` 与 `extension.yaml` 的 id/version 一致。
- 契约测试覆盖 operationId、path/method、schema、access 与资源码唯一性。
- 后端测试覆盖读、写、校验失败、未登录、无权限和写后读取。
- 扩展安装、启用后页面、菜单、API 与 slot 可见；停用、卸载后全部消失。
- 安装或卸载前后，`apps/portal/src/**`、`packages/console/src/**`、`packages/contracts/src/**`、`packages/prototype-api/src/**` 源码摘要不变。
- `pnpm check`、`pnpm build` 与相关 Playwright 用例通过。

可运行的端到端参考见 [`tests/extensions/plugin-lifecycle.test.ts`](../tests/extensions/plugin-lifecycle.test.ts) 与 [`scripts/test-plugin-lifecycle.mjs`](../scripts/test-plugin-lifecycle.mjs)。
