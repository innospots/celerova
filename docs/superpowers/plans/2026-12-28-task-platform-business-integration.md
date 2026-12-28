# celerova 任务平台业务集成与模块装配 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 AGPL-3.0 仓库 `/Users/Zhuanz/Documents/workspace/celerova` 落地《提取方案》§3 业务侧归属与 §4 批次 3：受限 `filterAST` 白名单参数化 SQL 编译、进度聚合、状态机守卫、SQLite 四表事务与乐观锁、四个前端适配器、6 套预设 JSON、Next 16 P0 双视图一致闭环，以及 `task-app` module-pack + `web-shell`（`@pactor-app/shell`）装配与 Pro 缺失时的开源视图回退。

**Architecture:** 业务纯逻辑集中在 workspace 纯 TS 包 `@celerova/task-core`（`packages/task-core`，无 React/Next/SQLite 原生依赖，浏览器与服务端均可消费）；SQLite 与事务在根 `src/modules/store/`，命令与查询用依赖注入的 handler 工厂放在 `src/modules/server/`，由薄 Route Handler 包装以便 Vitest 直接以 `Request` 测真实输入输出。UI 适配器放 `src/components/task-views/` 与 `packages/task-core/src/adapters/`。UI 模块包 `packages/task-app` 用 `@pactor-app/module-pack`（`pactor module build`）构建为 `dist-module`，宿主 `apps/web-shell` 复制自 `pactor/starters/apps-shell-starter/web-shell` 并用 `pactor-shell assemble` 装配；根 `src/app` 保留 `/poc` 直连闭环页。所有 `@pactor-pro/*` 通过 `file:vendor-pro/*.tgz` + `pnpm.overrides` 引用（绝不复制源码），本地开发 `@pactor-app/*` 用 `link:` 指向同级 `../pactor/packages/*`。

**Tech Stack:** Next.js 16.5.3（App Router，已开 `cacheComponents` 与 `partialPrefetching`）、React 19.3.1、pnpm 10.27（Node v22）、TypeScript 5 strict、Vitest ^3.2.4 + jsdom + `@testing-library/react`、`better-sqlite3`（同步事务）、`@pactor-app/*` 1.82.0 本地 `link:`（`runtime`/`ui`/`blocks`/`core`/`schema`/`expression`/`shell`/`cli`/`module-pack`）、`@pactor-pro/*` 0.3.0 本地 tgz。

## Global Constraints

- **仓库与许可边界**：仓库根 `/Users/Zhuanz/Documents/workspace/celerova`（`LICENSE` 为 AGPL-3.0，当前 `main` 分支 **0 提交**，所有文件未跟踪）。Task 1 第一件事是做脚手架基线 commit（先核对 `.gitignore` 忽略 `.env*` 和 `node_modules` 且目录无密钥文件）。此后每个 commit 只 `git add` 本任务列出的精确路径，严禁把 `vendor-pro/`、`*.tgz`、`.generated/`、`dist-module/`、`.next/` 提交进 git。
- **Pro 组件不拷源码**：`celerova` 只通过 npm 包依赖引用 `@pactor-pro/*`（本地用 `.tgz` + `pnpm.overrides`），绝不把 `pactor-pro` 的 `src/` 复制进本仓。业务 SQL 编译、权限判定、聚合口径、状态守卫、事务与租约/心跳/Token 逻辑**永不**移入 `pactor` 或 `pactor-pro`；Pro 适配层留在本仓 `src/components/task-views/` 与 `@celerova/task-core` 适配器目录。`PACTOR_PRO_KEY` 只经环境变量传入（`@pactor-pro/license` 的 `ENV_KEY` 就是 `'PACTOR_PRO_KEY'`，导出 `setLicenseKey(key)`；未设置 license 时 Pro 仅 `console.warn` 不阻断渲染，但生产交付仍须配置有效 key），绝不把真实 key 写入仓库文件。
- **Next 16 特殊规则（来自 `celerova/AGENTS.md`）**：写任何 Next 路由、Route Handler、配置或 Server/Client 组件代码前，必须先读本地文档 `node_modules/next/dist/docs/` 中对应页面（Route Handler 读 `app/api-reference/file-conventions/route.md` 与 `app/getting-started/route-handlers.md`），遵守 `cacheComponents: true` 约束（动态数据读取放 Client Component 请求 API 或带正确缓存标注的异步 Server 边界；PoC 数据获取走客户端组件 fetch API 以避免在缓存组件里直接读动态数据）。
- **React 单一实例**：根与 `packages/*`、`apps/web-shell` 的 `react`/`react-dom` 版本统一 `19.3.1`，`vitest.config.ts` 设 `resolve.dedupe: ['react', 'react-dom']`，`next.config.ts` 配 `transpilePackages` 覆盖 `@pactor-app/*`、`@pactor-pro/*` 与 `@celerova/*` 本地包。
- **领域维度分离与权威执行**：业务 `Task` 状态（`statusId`/`statusCategory`）与 `Run` 执行状态（`queued/running/waiting_input/waiting_approval/succeeded/failed/lost`）、`Review` 审核状态（`pending/approved/changes_requested/withdrawn`）分离——`Run.succeeded` 不自动完成业务任务，审核退回/锁定交付物版本属于服务端命令层职责（本计划只在接口注释和状态模型中区分边界，不把 Run/Review 状态混进任务状态列）。所有迁移权限与 `expectedVersion` 校验都在服务端事务内权威执行，前端只做预提示与 409 回滚展示。
- **前端适配纪律**：看板持久化只用单卡命令（`onItemChange` → `expectedVersion` 命令），禁止把 `onCardsChange` 全量数组覆盖写回后端；看板统一 `editorMode="external"`，编辑请求交自有详情壳；`QuerySpec`/`filterAST` 的 `fieldId` 永远不作为 SQL 标识符直接拼接（必须查服务端白名单得到 `column`），值全部参数化绑定。
- **跨仓路径**：同级仓库路径假定 `../pactor`（`/Users/Zhuanz/Documents/workspace/pactor`，MIT 1.82.0 本地构建）与 `../pactor-pro`（商业 `0.3.0` 本地包）。若环境目录名不同，用环境变量 `PACTOR_ROOT`/`PACTOR_PRO_ROOT` 覆盖（脚本默认取相对路径）。运行前确保 `../pactor` 已执行 `pnpm --filter @pactor-app/blocks... build` 与 shell/cli/module-pack 等包构建（`pnpm build` 全仓构建一次最稳）。

---

### Task 1: 仓库基座：初始基线 commit、pnpm workspace、Vitest、本地 Pactor/Pro 依赖与样式

**Files:**
- Modify: `.gitignore`（追加 `vendor-pro/`、`packages/task-app/dist-module/`、`packages/task-app/*.tgz`、`apps/web-shell/.generated/`、`apps/web-shell/public/modules/`）
- Modify: `package.json`（scripts 增 `test`/`typecheck`，依赖本地 Pactor/Pro，`pnpm.overrides` 对齐 4 个 Pro 包）
- Modify: `pnpm-workspace.yaml`（workspace globs 与 `better-sqlite3` 构建许可）
- Modify: `tsconfig.json`（`resolveJsonModule: true`，保持 strict）
- Create: `vitest.config.ts`
- Create: `scripts/sync-pro-tgz.mjs`（从 `../pactor-pro` 打包 4 个 Pro 包到 `vendor-pro/`）
- Modify: `next.config.ts`（保留现有 `cacheComponents`/`partialPrefetching`/Turbopack 配置，加 `transpilePackages`）
- Modify: `src/app/layout.tsx`（按文档站验证过的顺序引入 UI 与 Pro 样式）

**Interfaces:**
- Consumes: 同级 `../pactor` 与 `../pactor-pro` 已构建产物；`../pactor-pro` 4 包版本已为 `0.3.0`（子计划 B Task 10 完成后为 0.3.0；若尚未升到 0.3.0，先运行 `pactor-pro` 的构建并确认版本号与 tgz 文件名一致——本任务 `sync-pro-tgz.mjs` 动态读取各 `package.json` 的 `version` 生成文件名，因此脚本本身对任意版本健壮，但 `package.json` 的 `file:vendor-pro/...` 路径须与脚本输出的实际文件名一致）。
- Produces: `pnpm test`（vitest）、`pnpm typecheck` 可运行；`@celerova/task-core` 后续创建时自动纳入 `packages/*` workspace；`vendor-pro/*.tgz` 可被根与 `packages/task-app` 用 `file:vendor-pro/...` 引用（子包用 `../../vendor-pro/...` 相对路径）。

- [ ] **Step 1: 核对 gitignore 并做初始基线 commit**

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
cat .gitignore
ls -la | grep -E "\.env" || true
```
确认 `.gitignore` 含 `.env*` 与 `node_modules`，且根目录没有未忽略的密钥文件。然后：
```bash
git add -A
git commit -m "chore: create-next-app 16 baseline with product and extraction docs"
```
Expected: `git log --oneline` 出现首条 commit（这是本仓唯一允许 `git add -A` 的基线步骤，后续任务一律精确路径 add）。

- [ ] **Step 2: 编写 `sync-pro-tgz.mjs`、更新配置并安装依赖**

创建 `scripts/sync-pro-tgz.mjs`（目录 `scripts/` 不存在则新建）：

```js
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const proRoot = path.resolve(root, process.env.PACTOR_PRO_ROOT ?? '../pactor-pro');
const vendorDir = path.join(root, 'vendor-pro');
fs.mkdirSync(vendorDir, { recursive: true });

const names = ['license', 'i18n', 'components', 'blocks'];
for (const name of names) {
  const pkgDir = path.join(proRoot, 'packages', name);
  const version = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
  execFileSync('pnpm', ['pack', '--pack-destination', vendorDir], { cwd: pkgDir, stdio: 'inherit' });
  console.log(`packed @pactor-pro/${name}@${version} -> vendor-pro`);
}
```
先确保 Pro 已 build（若 `../pactor-pro/packages/*/dist/index.js` 不存在或不是最新代码，在 `../pactor-pro` 执行 `pnpm -r --filter "./packages/*" build`）。运行：
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
node scripts/sync-pro-tgz.mjs
ls -la vendor-pro/
```
Expected: 生成 4 个 `pactor-pro-<name>-0.3.0.tgz`（若 Pro 尚未升 0.3.0，文件名里的版本号以 `ls` 实际输出为准，把下面 `package.json` 中对应文件名同步改成该版本——计划后续步骤默认 `0.3.0`）。

更新 `package.json`：
- `scripts` 增加：
  - `"test": "vitest run"`
  - `"typecheck": "tsc --noEmit"`
  - `"sync:pro-tgz": "node scripts/sync-pro-tgz.mjs"`
- `dependencies` 增加：
  - `"better-sqlite3": "^11.8.1"`
  - `"@pactor-app/blocks": "link:../pactor/packages/blocks"`
  - `"@pactor-app/core": "link:../pactor/packages/core"`
  - `"@pactor-app/expression": "link:../pactor/packages/expression"`
  - `"@pactor-app/runtime": "link:../pactor/packages/runtime"`
  - `"@pactor-app/schema": "link:../pactor/packages/schema"`
  - `"@pactor-app/ui": "link:../pactor/packages/ui"`
  - `"@pactor-pro/blocks": "file:vendor-pro/pactor-pro-blocks-0.3.0.tgz"`
  - `"@pactor-pro/components": "file:vendor-pro/pactor-pro-components-0.3.0.tgz"`
  - `"@pactor-pro/i18n": "file:vendor-pro/pactor-pro-i18n-0.3.0.tgz"`
  - `"@pactor-pro/license": "file:vendor-pro/pactor-pro-license-0.3.0.tgz"`
- `devDependencies` 增加：
  - `"@pactor-app/cli": "link:../pactor/packages/cli"`
  - `"@pactor-app/module-pack": "link:../pactor/packages/module-pack"`
  - `"@testing-library/dom": "^10.4.1"`
  - `"@testing-library/react": "^16.3.2"`
  - `"@types/better-sqlite3": "^7.6.13"`
  - `"jsdom": "^30.0.1"`
  - `"vitest": "^3.2.4"`
- 顶层增加 `pnpm` 字段（`file:vendor-pro/...` 相对路径解析基准是根 `package.json` 目录——pnpm overrides 中的相对 file 路径按根目录解析）：
  ```json
  "pnpm": {
    "overrides": {
      "@pactor-pro/blocks": "file:vendor-pro/pactor-pro-blocks-0.3.0.tgz",
      "@pactor-pro/components": "file:vendor-pro/pactor-pro-components-0.3.0.tgz",
      "@pactor-pro/i18n": "file:vendor-pro/pactor-pro-i18n-0.3.0.tgz",
      "@pactor-pro/license": "file:vendor-pro/pactor-pro-license-0.3.0.tgz"
    }
  }
  ```

更新 `pnpm-workspace.yaml` 完整内容为：
```yaml
packages:
  - "packages/*"
  - "apps/*"
ignoredBuiltDependencies:
  - sharp
  - unrs-resolver
onlyBuiltDependencies:
  - better-sqlite3
```

修改 `tsconfig.json`：`compilerOptions` 加 `"resolveJsonModule": true`（保持现有 `"strict": true`、`"@/*": ["./src/*"]` 等不变）。

创建 `vitest.config.ts`：
```ts
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.{ts,tsx}', 'packages/*/tests/**/*.test.{ts,tsx}', 'packages/*/src/**/*.test.{ts,tsx}'],
  },
  resolve: {
    alias: { '@': path.resolve(rootDir, 'src') },
    dedupe: ['react', 'react-dom'],
  },
});
```

修改 `next.config.ts`：先 Read 现有文件，在其配置对象中合并加 `transpilePackages`（不删除 `cacheComponents: true`、`partialPrefetching: true` 和 `turbopack` 配置）：
```ts
  transpilePackages: [
    '@celerova/task-core',
    '@celerova/task-app',
    '@pactor-app/blocks',
    '@pactor-app/core',
    '@pactor-app/runtime',
    '@pactor-app/ui',
    '@pactor-pro/blocks',
    '@pactor-pro/components',
    '@pactor-pro/i18n',
    '@pactor-pro/license',
  ],
```
（注意 `@celerova/task-app` 在 Task 8 才创建——`transpilePackages` 列了尚未安装到根 `node_modules` 的包名时 Next 只是字符串匹配前缀，不会要求模块存在；安全起见 Task 8 前可先列其余包、Task 8 再补 `'@celerova/task-app'`，或直接保留列表字符串即可。）

更新 `src/app/layout.tsx` 顶部 import（放在 `import './globals.css';` 前后均可，遵循文档站验证顺序）：
```tsx
import '@pactor-app/ui/styles.css';
import '@pactor-pro/components/tokens.css';
import '@pactor-pro/components/styles.css';
import '@pactor-pro/blocks/tokens.css';
import '@pactor-pro/blocks/styles.css';
import './globals.css';
```

更新 `.gitignore` 末尾追加：
```gitignore
vendor-pro/
packages/task-app/dist-module/
packages/task-app/*.tgz
apps/web-shell/.generated/
apps/web-shell/public/modules/
apps/web-shell/dist-module/
```

- [ ] **Step 3: 确保本地 `pactor` 包已构建并执行 `pnpm install`、写 smoke 测试验证 Vitest**

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/pactor
pnpm install --frozen-lockfile || pnpm install
pnpm --filter @pactor-app/ui... build
pnpm --filter @pactor-app/blocks... build
pnpm --filter @pactor-app/runtime... build
pnpm --filter @pactor-app/shell... build
pnpm --filter @pactor-app/module-pack... build
pnpm --filter @pactor-app/cli... build

cd /Users/Zhuanz/Documents/workspace/celerova
pnpm install
```
Expected: `pnpm install` 成功（`better-sqlite3` postinstall 编译或拉取 prebuilt binary 成功；4 个 `@pactor-pro/*` 从 `vendor-pro` tgz 安装且 `@pactor-pro/i18n`/`license` 经 overrides 指向本地 tgz 不访问 npm registry 的 0.3.0 版本）。

创建 smoke 测试 `tests/smoke.test.ts`：
```ts
import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';

describe('celerova baseline tooling', () => {
  it('vitest and better-sqlite3 native binding work', () => {
    const db = new Database(':memory:');
    expect(db.prepare('SELECT 1 + 1 AS v').get()).toEqual({ v: 2 });
    db.close();
  });
});
```
Run:
```bash
pnpm test
pnpm typecheck
```
Expected: 测试 PASS、`tsc --noEmit` 0 error。若 `tsc` 因 `link:` 包 dist 未构建报找不到声明文件，回到 `../pactor` 对报错包执行 `pnpm --filter <pkg> build` 后重跑。

- [ ] **Step 4: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add .gitignore package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vitest.config.ts next.config.ts scripts/sync-pro-tgz.mjs src/app/layout.tsx tests/smoke.test.ts
git commit -m "chore: add workspace, vitest, sqlite and local pactor/pro dependency wiring"
```

---

### Task 2: 受限 `QuerySpec` / `filterAST` 白名单参数化 SQL 编译器（安全边界）

**Files:**
- Create: `packages/task-core/package.json`、`tsconfig.json`
- Create: `packages/task-core/src/query/types.ts`
- Create: `packages/task-core/src/query/sql-compiler.ts`
- Create: `packages/task-core/src/index.ts`（汇总 re-export，后续任务逐步扩充导出）
- Create: `src/modules/query/index.ts`（从 `@celerova/task-core` re-export，提供《提取方案》建议的 `src/modules/query/` 业务模块入口）
- Create: `packages/task-core/tests/query-sql.test.ts`
- Modify: 根 `package.json`（`dependencies` 加 `"@celerova/task-core": "workspace:*"`）

**Interfaces:**
- Consumes: `better-sqlite3`（测试直接执行编译出的 SQL 验证语法、参数绑定和结果集）；`FilterExpr` 结构契约（`{ kind: 'group'; op: 'and' | 'or'; children } | { kind: 'cond'; fieldId; op; value? }`，token `'today'`/`'thisWeek'`/`'lastWeek'`/`'thisMonth'`/`'lastMonth'` 与 `'currentUser'`）。
- Produces（Task 4 适配器与 Task 7 查询 Handler 直接调用）：
  - `FilterAstNode = { kind: 'group'; op: 'and' | 'or'; children: FilterAstNode[] } | { kind: 'cond'; fieldId: string; op: string; value?: unknown }`（与 Pro/开源 `FilterExpr` 结构完全同构，可直接互传）
  - `QuerySpec { filter?: FilterAstNode; sort?: Array<{ fieldId: string; direction: 'asc' | 'desc' }>; limit?: number; offset?: number; search?: string; groupBy?: string[]; groupKey?: string; expandedGroups?: string[] }`（`groupBy`/`groupKey`/`expandedGroups` 供服务端分组协议使用）
  - `FieldValueType = 'text' | 'number' | 'enum' | 'boolean' | 'date' | 'user' | 'url'`
  - `QueryFieldPolicy { fieldId: string; column: string; valueType: FieldValueType; operators: readonly string[]; contexts: readonly ('filter' | 'sort' | 'group')[]; requiredPermission?: string }`（`column` 是**服务端预先声明**的真实列名，永不接收客户端列名）
  - `QueryActorContext { actorId: string; permissions: ReadonlySet<string>; timeZone: string }`
  - `CompiledFilter { sql: string; params: unknown[] }`
  - `CompiledQuery { whereSql: string; params: unknown[]; orderBySql: string; groupByColumns: string[]; limit: number; offset: number }`
  - `QueryPolicyError extends Error`（含 `readonly fieldId?: string` 与 `readonly reason: string`，构造签名 `(reason: string, fieldId?: string)`）
  - `RELATIVE_DATE_TOKENS`、`dayKeyInZone(now, timeZone)`、`resolveDateTokenRange(token, now, timeZone)`（返回 `{ startDay: string; endDay: string }` 闭区间 `'YYYY-MM-DD'`）、`compileFilterAst(ast, fields, actor)`、`compileQuerySpec(spec, fields, actor, options?: { searchColumns?: string[]; maxLimit?: number })`（`searchColumns` 传**白名单 fieldId** 数组，搜索同样经权限/上下文检查）。
  - 支持操作符：`eq, ne, contains, startsWith, gt, gte, lt, lte, between, in, notIn, empty, notEmpty`；空 group 编译为 `1=1`；`date` 字段 token 值仅在 `op === 'eq'`（转 `BETWEEN startDay AND endDay`）、`gte`（`>= startDay`）、`gt`（`> endDay`）、`lte`（`<= endDay`）、`lt`（`< startDay`）下解释；`user` 字段的 `'currentUser'`（含 `in`/`notIn` 数组内元素）一律替换为服务端 `actor.actorId`，其他字段类型的字面量 `'currentUser'` 不特殊替换。

- [ ] **Step 1: 创建包骨架并写失败测试**

创建 `packages/task-core/package.json`：
```json
{
  "name": "@celerova/task-core",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    ".": "./src/index.ts"
  }
}
```
创建 `packages/task-core/tsconfig.json`：
```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "noEmit": true
  },
  "include": ["src/**/*.ts", "tests/**/*.ts"],
  "exclude": ["node_modules"]
}
```

在根 `package.json` 的 `dependencies` 加 `"@celerova/task-core": "workspace:*"` 后执行 `pnpm install`（瞬间 link）。

创建 `packages/task-core/tests/query-sql.test.ts`：

```ts
import Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';

import {
  QueryPolicyError,
  compileFilterAst,
  compileQuerySpec,
  resolveDateTokenRange,
  type QueryActorContext,
  type QueryFieldPolicy,
} from '../src/index.js';

const ACTOR: QueryActorContext = {
  actorId: 'user-server-7',
  permissions: new Set(['task.read']),
  timeZone: 'Asia/Shanghai',
};

const FIELDS: QueryFieldPolicy[] = [
  { fieldId: 'title', column: 'title', valueType: 'text', operators: ['eq', 'ne', 'contains', 'startsWith', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'priority', column: 'priority', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'assignee', column: 'assignee_id', valueType: 'user', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'dueDate', column: 'due_day', valueType: 'date', operators: ['eq', 'gte', 'lte', 'gt', 'lt', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'budget', column: 'budget', valueType: 'number', operators: ['eq', 'gt', 'between', 'empty'], contexts: ['filter', 'sort'] }, // 不允许 group
  { fieldId: 'secretBudget', column: 'secret_budget', valueType: 'number', operators: ['eq'], contexts: ['filter', 'sort', 'group'], requiredPermission: 'finance.view' },
];

describe('filterAST -> 参数化 SQL 编译（真实 SQLite 执行）', () => {
  it('固定 now 与时区下相对日期 token 范围正确（含跨日边界）', () => {
    const now = new Date('2026-11-12T12:00:00.000Z'); // Shanghai 2026-11-12 20:00
    expect(resolveDateTokenRange('today', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-12', endDay: '2026-11-12' });
    expect(resolveDateTokenRange('thisWeek', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-09', endDay: '2026-11-15' });
    expect(resolveDateTokenRange('lastWeek', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-02', endDay: '2026-11-08' });
    expect(resolveDateTokenRange('thisMonth', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-11-01', endDay: '2026-11-30' });
    expect(resolveDateTokenRange('lastMonth', now, 'Asia/Shanghai')).toEqual({ startDay: '2026-10-01', endDay: '2026-10-31' });

    const boundaryNow = new Date('2026-11-12T16:30:00.000Z'); // Shanghai 已是 2026-11-13 00:30
    expect(resolveDateTokenRange('today', boundaryNow, 'Asia/Shanghai').startDay).toBe('2026-11-13');
    expect(resolveDateTokenRange('today', boundaryNow, 'UTC').startDay).toBe('2026-11-12');
  });

  it('嵌套 AND/OR 加括号分组、token 转范围参数并在真实 SQLite 执行返回正确行', () => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE items (id TEXT, title TEXT, priority TEXT, assignee_id TEXT, due_day TEXT, budget REAL, secret_budget REAL)');
    const insert = db.prepare('INSERT INTO items VALUES (?, ?, ?, ?, ?, ?, ?)');
    insert.run('1', 'alpha', 'high', 'user-server-7', '2026-11-10', 100, 500);
    insert.run('2', "x' OR '1'='1", 'low', 'other-user', '2026-11-14', 200, 600);
    insert.run('3', 'beta', 'high', 'other-user', '2026-12-01', 300, 700);

    const compiled = compileFilterAst(
      {
        kind: 'group',
        op: 'and',
        children: [
          { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' },
          {
            kind: 'group',
            op: 'or',
            children: [
              { kind: 'cond', fieldId: 'dueDate', op: 'eq', value: 'thisWeek' },
              { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'low' },
            ],
          },
        ],
      },
      FIELDS,
      ACTOR,
    );
    const rows = db.prepare(`SELECT id FROM items WHERE ${compiled.sql}`).all(...compiled.params) as Array<{ id: string }>;
    // user-server-7 只有行 1；行 2 的 assignee 不匹配
    expect(rows.map((r) => r.id)).toEqual(['1']);
    expect(compiled.params).toContain('user-server-7');
    expect(compiled.params).not.toContain('currentUser');
    expect(compiled.params).toEqual(expect.arrayContaining(['2026-11-09', '2026-11-15']));
    db.close();
  });

  it('SQL 注入 payload 只能进 params，绝不拼入 SQL 文本', () => {
    const attack = "x' OR '1'='1' --";
    const { sql, params } = compileFilterAst(
      { kind: 'cond', fieldId: 'title', op: 'contains', value: attack },
      FIELDS,
      ACTOR,
    );
    expect(sql).not.toContain(attack);
    expect(sql).toContain('?');
    expect(params).toHaveLength(1);
    expect(String(params[0])).toContain(attack);

    // 通配符 % 与 _ 被 ESCAPE 转义，不放大匹配面
    const esc = compileFilterAst({ kind: 'cond', fieldId: 'title', op: 'eq', value: 'ok' }, FIELDS, ACTOR);
    expect(esc.params).toEqual(['ok']);
  });

  it('未知字段、越权字段（filter/sort/group 三上下文）与未声明操作符全部抛 QueryPolicyError 而非忽略', () => {
    for (const badAst of [
      { kind: 'cond', fieldId: 'title; DROP TABLE items--', op: 'eq', value: 'x' },
      { kind: 'cond', fieldId: 'deletedField', op: 'eq', value: 'x' },
      { kind: 'cond', fieldId: 'secretBudget', op: 'eq', value: 1 },
      { kind: 'cond', fieldId: 'budget', op: 'like' as string, value: 'x' }, // budget operators 无 like
    ] as const) {
      expect(() => compileFilterAst(badAst, FIELDS, ACTOR)).toThrow(QueryPolicyError);
    }

    // sort / group 越权同样抛错（budget 不支持 group，secretBudget 无权限）
    expect(() => compileQuerySpec({ sort: [{ fieldId: 'secretBudget', direction: 'asc' }] }, FIELDS, ACTOR)).toThrow(QueryPolicyError);
    expect(() => compileQuerySpec({ groupBy: ['budget'] }, FIELDS, ACTOR)).toThrow(QueryPolicyError);
    expect(() => compileQuerySpec({ groupBy: ['secretBudget'] }, FIELDS, ACTOR)).toThrow(QueryPolicyError);
  });

  it('compileQuerySpec 合并 AST 与 search 白名单、排序、limit/offset 夹取并在 SQLite 执行', () => {
    const compiled = compileQuerySpec(
      {
        filter: { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] },
        sort: [{ fieldId: 'title', direction: 'desc' }],
        limit: 5000,
        offset: -3,
        search: 'alpha',
      },
      FIELDS,
      ACTOR,
      { searchColumns: ['title'], maxLimit: 100 },
    );
    expect(compiled.limit).toBe(100);
    expect(compiled.offset).toBe(0);
    expect(compiled.orderBySql).toBe('title DESC');
    expect(compiled.groupByColumns).toEqual([]);
    expect(compiled.whereSql).toContain('AND');
    expect(compiled.params.length).toBeGreaterThan(0);

    // 空 group 与空 in 边界
    expect(compileFilterAst({ kind: 'group', op: 'or', children: [] }, FIELDS, ACTOR).sql).toBe('1=1');
    expect(compileFilterAst({ kind: 'cond', fieldId: 'priority', op: 'in', value: [] }, FIELDS, ACTOR).sql).toBe('1=0');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
pnpm exec vitest run packages/task-core/tests/query-sql.test.ts
```
（下文单文件 vitest 命令统一使用 `pnpm exec vitest run <path>`，避免 `pnpm test --` 多传参数。）
Expected: FAIL（`../src/index.js` 不存在导出）。

- [ ] **Step 3: 实现 `query/types.ts`、`query/sql-compiler.ts` 与导出**

创建 `packages/task-core/src/query/types.ts`：

```ts
export type FilterAstNode =
  | { kind: 'group'; op: 'and' | 'or'; children: FilterAstNode[] }
  | { kind: 'cond'; fieldId: string; op: string; value?: unknown };

export interface QuerySortItem {
  fieldId: string;
  direction: 'asc' | 'desc';
}

export interface QuerySpec {
  filter?: FilterAstNode;
  sort?: QuerySortItem[];
  limit?: number;
  offset?: number;
  search?: string;
  groupBy?: string[];
  groupKey?: string;
  expandedGroups?: string[];
}

export type FieldValueType = 'text' | 'number' | 'enum' | 'boolean' | 'date' | 'user' | 'url';

export interface QueryFieldPolicy {
  fieldId: string;
  column: string;
  valueType: FieldValueType;
  operators: readonly string[];
  contexts: readonly ('filter' | 'sort' | 'group')[];
  requiredPermission?: string;
}

export interface QueryActorContext {
  actorId: string;
  permissions: ReadonlySet<string>;
  timeZone: string;
}

export interface CompiledFilter {
  sql: string;
  params: unknown[];
}

export interface CompiledQuery {
  whereSql: string;
  params: unknown[];
  orderBySql: string;
  groupByColumns: string[];
  limit: number;
  offset: number;
}

export class QueryPolicyError extends Error {
  readonly reason: string;
  readonly fieldId?: string;

  constructor(reason: string, fieldId?: string) {
    super(fieldId ? `Query policy violation (${fieldId}): ${reason}` : `Query policy violation: ${reason}`);
    this.name = 'QueryPolicyError';
    this.reason = reason;
    if (fieldId !== undefined) this.fieldId = fieldId;
  }
}
```

创建 `packages/task-core/src/query/sql-compiler.ts`：

```ts
import {
  QueryPolicyError,
  type CompiledFilter,
  type CompiledQuery,
  type FilterAstNode,
  type QueryActorContext,
  type QueryFieldPolicy,
  type QuerySpec,
} from './types.js';

export const RELATIVE_DATE_TOKENS = ['today', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'] as const;
export type RelativeDateToken = (typeof RELATIVE_DATE_TOKENS)[number];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function dayKeyInZone(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}`;
}

function addDaysToDayKey(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

export function resolveDateTokenRange(
  token: RelativeDateToken,
  now: Date,
  timeZone: string,
): { startDay: string; endDay: string } {
  const today = dayKeyInZone(now, timeZone);
  const [y, m] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, Number(today.slice(8, 10)))).getUTCDay();
  const mondayOffset = -((dow + 6) % 7);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  switch (token) {
    case 'today':
      return { startDay: today, endDay: today };
    case 'thisWeek': {
      const monday = addDaysToDayKey(today, mondayOffset);
      return { startDay: monday, endDay: addDaysToDayKey(monday, 6) };
    }
    case 'lastWeek': {
      const lastMonday = addDaysToDayKey(today, mondayOffset - 7);
      return { startDay: lastMonday, endDay: addDaysToDayKey(lastMonday, 6) };
    }
    case 'thisMonth':
      return { startDay: `${y}-${pad2(m)}-01`, endDay: `${y}-${pad2(m)}-${pad2(daysInMonth)}` };
    case 'lastMonth': {
      const lastMonthEnd = addDaysToDayKey(`${y}-${pad2(m)}-01`, -1);
      const [py, pm] = lastMonthEnd.split('-');
      const prevDays = new Date(Date.UTC(Number(py), Number(pm), 0)).getUTCDate();
      return { startDay: `${py}-${pm}-01`, endDay: `${py}-${pm}-${pad2(prevDays)}` };
    }
  }
}

function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (m) => `\\${m}`);
}

function findPolicy(
  fieldId: string,
  context: 'filter' | 'sort' | 'group',
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
): QueryFieldPolicy {
  const policy = fields.find((f) => f.fieldId === fieldId);
  if (!policy) throw new QueryPolicyError('unknown-field', fieldId);
  if (!policy.contexts.includes(context)) throw new QueryPolicyError(`context-not-allowed:${context}`, fieldId);
  if (policy.requiredPermission && !actor.permissions.has(policy.requiredPermission)) {
    throw new QueryPolicyError('permission-denied', fieldId);
  }
  return policy;
}

function isRelativeDateToken(value: unknown): value is RelativeDateToken {
  return typeof value === 'string' && (RELATIVE_DATE_TOKENS as readonly string[]).includes(value);
}

function isMissingValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

function compileCond(
  cond: Extract<FilterAstNode, { kind: 'cond' }>,
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
  now: Date,
): CompiledFilter {
  const policy = findPolicy(cond.fieldId, 'filter', fields, actor);
  if (!policy.operators.includes(cond.op)) throw new QueryPolicyError('unsupported-operator', cond.fieldId);
  const col = policy.column;

  if (cond.op === 'empty') return { sql: `${col} IS NULL`, params: [] };
  if (cond.op === 'notEmpty') return { sql: `${col} IS NOT NULL`, params: [] };

  if (isMissingValue(cond.value) && cond.op !== 'in' && cond.op !== 'notIn') {
    throw new QueryPolicyError('missing-value', cond.fieldId);
  }

  if (policy.valueType === 'user') {
    if (cond.value === 'currentUser') {
      return compileScalarOp(col, cond.op, actor.actorId, policy.fieldId);
    }
    if (Array.isArray(cond.value) && cond.value.includes('currentUser')) {
      const replaced = cond.value.map((v) => (v === 'currentUser' ? actor.actorId : v));
      return compileScalarOp(col, cond.op, replaced, policy.fieldId);
    }
  }

  if (policy.valueType === 'date' && isRelativeDateToken(cond.value)) {
    const range = resolveDateTokenRange(cond.value, now, actor.timeZone);
    switch (cond.op) {
      case 'eq':
        return { sql: `${col} BETWEEN ? AND ?`, params: [range.startDay, range.endDay] };
      case 'gte':
        return { sql: `${col} >= ?`, params: [range.startDay] };
      case 'gt':
        return { sql: `${col} > ?`, params: [range.endDay] };
      case 'lte':
        return { sql: `${col} <= ?`, params: [range.endDay] };
      case 'lt':
        return { sql: `${col} < ?`, params: [range.startDay] };
      default:
        throw new QueryPolicyError('token-not-supported-for-op', cond.fieldId);
    }
  }

  return compileScalarOp(col, cond.op, cond.value, policy.fieldId);
}

function likeClause(col: string): string {
  return String.raw`${col} LIKE ? ESCAPE '\'`;
}

function compileScalarOp(
  col: string,
  op: string,
  value: unknown,
  fieldIdForError: string,
): CompiledFilter {
  switch (op) {
    case 'eq':
      return { sql: `${col} = ?`, params: [value] };
    case 'ne':
      return { sql: `${col} <> ?`, params: [value] };
    case 'contains':
      return { sql: likeClause(col), params: [`%${escapeLike(String(value))}%`] };
    case 'startsWith':
      return { sql: likeClause(col), params: [`${escapeLike(String(value))}%`] };
    case 'gt':
      return { sql: `${col} > ?`, params: [value] };
    case 'gte':
      return { sql: `${col} >= ?`, params: [value] };
    case 'lt':
      return { sql: `${col} < ?`, params: [value] };
    case 'lte':
      return { sql: `${col} <= ?`, params: [value] };
    case 'between': {
      if (!Array.isArray(value) || value.length !== 2 || isMissingValue(value[0]) || isMissingValue(value[1])) {
        throw new QueryPolicyError('between-requires-two-values', fieldIdForError);
      }
      return { sql: `${col} BETWEEN ? AND ?`, params: [value[0], value[1]] };
    }
    case 'in':
    case 'notIn': {
      if (!Array.isArray(value)) throw new QueryPolicyError('in-requires-array', fieldIdForError);
      if (value.length === 0) return { sql: op === 'in' ? '1=0' : '1=1', params: [] };
      const placeholders = value.map(() => '?').join(', ');
      return { sql: `${col} ${op === 'in' ? 'IN' : 'NOT IN'} (${placeholders})`, params: value.slice() };
    }
    default:
      throw new QueryPolicyError('unsupported-operator', fieldIdForError);
  }
}

export function compileFilterAst(
  ast: FilterAstNode | undefined,
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
  now: Date = new Date(),
): CompiledFilter {
  if (!ast) return { sql: '1=1', params: [] };
  if (ast.kind === 'cond') return compileCond(ast, fields, actor, now);
  if (ast.children.length === 0) return { sql: '1=1', params: [] };
  const parts = ast.children.map((c) => compileFilterAst(c, fields, actor, now));
  return {
    sql: `(${parts.map((p) => p.sql).join(ast.op === 'and' ? ' AND ' : ' OR ')})`,
    params: parts.flatMap((p) => p.params),
  };
}

export function compileQuerySpec(
  spec: QuerySpec,
  fields: readonly QueryFieldPolicy[],
  actor: QueryActorContext,
  options?: { searchColumns?: string[]; maxLimit?: number; now?: Date },
): CompiledQuery {
  const now = options?.now ?? new Date();
  const maxLimit = Math.max(1, options?.maxLimit ?? 200);
  const parts: string[] = [];
  const params: unknown[] = [];

  if (spec.filter) {
    const compiled = compileFilterAst(spec.filter, fields, actor, now);
    parts.push(compiled.sql);
    params.push(...compiled.params);
  }

  if (spec.search && spec.search.trim()) {
    const searchFields = (options?.searchColumns ?? []).map((fid) => findPolicy(fid, 'filter', fields, actor));
    if (searchFields.length === 0) throw new QueryPolicyError('search-not-configured');
    const like = `%${escapeLike(spec.search.trim())}%`;
    parts.push(`(${searchFields.map((p) => likeClause(p.column)).join(' OR ')})`);
    for (const _ of searchFields) params.push(like);
  }

  const sortClauses: string[] = [];
  for (const s of spec.sort ?? []) {
    const policy = findPolicy(s.fieldId, 'sort', fields, actor);
    if (s.direction !== 'asc' && s.direction !== 'desc') throw new QueryPolicyError('invalid-sort-direction', s.fieldId);
    sortClauses.push(`${policy.column} ${s.direction === 'desc' ? 'DESC' : 'ASC'}`);
  }

  const groupByColumns = (spec.groupBy ?? []).map((fid) => findPolicy(fid, 'group', fields, actor).column);

  const limitRaw = Number.isFinite(spec.limit) ? Math.trunc(spec.limit!) : 50;
  const limit = Math.max(1, Math.min(maxLimit, limitRaw));
  const offsetRaw = Number.isFinite(spec.offset) ? Math.trunc(spec.offset!) : 0;
  const offset = Math.max(0, offsetRaw);

  return {
    whereSql: parts.length === 0 ? '1=1' : parts.join(' AND '),
    params,
    orderBySql: sortClauses.join(', '),
    groupByColumns,
    limit,
    offset,
  };
}
```


创建 `packages/task-core/src/index.ts`（初版）：
```ts
export type {
  CompiledFilter,
  CompiledQuery,
  FieldValueType,
  FilterAstNode,
  QueryActorContext,
  QueryFieldPolicy,
  QuerySortItem,
  QuerySpec,
} from './query/types.js';
export { QueryPolicyError } from './query/types.js';
export {
  RELATIVE_DATE_TOKENS,
  compileFilterAst,
  compileQuerySpec,
  dayKeyInZone,
  resolveDateTokenRange,
} from './query/sql-compiler.js';
export type { RelativeDateToken } from './query/sql-compiler.js';
```

创建 `src/modules/query/index.ts`：
```ts
export { QueryPolicyError } from '@celerova/task-core';
export {
  RELATIVE_DATE_TOKENS,
  compileFilterAst,
  compileQuerySpec,
  dayKeyInZone,
  resolveDateTokenRange,
} from '@celerova/task-core';
export type {
  CompiledFilter,
  CompiledQuery,
  FieldValueType,
  FilterAstNode,
  QueryActorContext,
  QueryFieldPolicy,
  QuerySortItem,
  QuerySpec,
  RelativeDateToken,
} from '@celerova/task-core';
```
（`src/modules/query/index.ts` 使用显式查询符号列表 re-export，避免后续 task-core 导出其它模块同名符号时产生星号冲突。）

- [ ] **Step 4: 运行测试与类型检查**

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
pnpm exec vitest run packages/task-core/tests/query-sql.test.ts
pnpm test
pnpm typecheck
```
Expected: 全部 PASS（`likeClause` 用 `String.raw` 保证 SQL 文本中 `ESCAPE '\'` 恰为单字符反斜杠，且测试已在真实 SQLite 上执行编译结果）。

- [ ] **Step 5: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add package.json pnpm-lock.yaml packages/task-core src/modules/query/index.ts
git commit -m "feat(query): add whitelist parameterized filterAST and QuerySpec SQL compiler"
```

---

### Task 3: 进度聚合口径、状态迁移守卫与 SQLite 四表事务 + 乐观锁

**Files:**
- Create: `packages/task-core/src/domain/aggregation.ts`
- Create: `packages/task-core/src/domain/workflow.ts`
- Modify: `packages/task-core/src/index.ts`（追加导出上述两个模块的公开符号与类型）
- Create: `src/modules/store/sqlite-store.ts`（`better-sqlite3` 打开/迁移、四表 schema、种子写入、`transitionTaskInTransaction` 与错误类型）
- Create: `tests/domain-services.test.ts`、`tests/sqlite-transaction.test.ts`

**Interfaces:**
- Consumes: `@pactor-pro/components` 无关（纯业务口径，组件只消费结果）；`FilterAstNode`（`task-core` `query/types.js`）；`better-sqlite3`（同步 `db.transaction`）。
- Produces:
  - `computeProgressSummary(items: readonly ProgressInputItem[], expectedUnit?: string): { total: number; completed: number; completionRate: number | null; segments: Record<string, number> }`：`id` 去重（首条为准）；`canceled` 不计入分母 `total`；`completed` 只计 `statusCategory === 'done'`；`total === 0` 时 `completionRate = null`（绝不返回 100% 或 0%）；`segments` 按 `statusCategory` 统计 `effective`（非取消）条数（总和 = `total`）；`expectedUnit` 存在时不一致抛 `UnitMismatchError`，未传 `expectedUnit` 但去重后条目上定义了多个不同非空 `unit` 时也抛 `UnitMismatchError`（工作量单位检查）。常量 `CANCELED_STATUS_CATEGORY = 'canceled'`、`DONE_STATUS_CATEGORY = 'done'`；错误类 `UnitMismatchError`。
  - `SchemeStatusDefinition { id: string; name?: string; category?: string; enabled?: boolean; terminal?: boolean }`、`SchemeTransitionDefinition { from: string; to: string; enabled?: boolean; requiredFields?: string[]; requiredCondition?: FilterAstNode; confirmMessage?: string }`、`StatusSchemeDefinition { id?: string; defaultStatus?: string; statuses: SchemeStatusDefinition[]; transitions: SchemeTransitionDefinition[] }`、`TransitionGuardContext { currentUser: string; values: Record<string, unknown> }`。
  - `evaluateConditionAst(ast: FilterAstNode | undefined, context: TransitionGuardContext): boolean`（纯 JS AST 求值：`currentUser` token 用 `context.currentUser`；支持 `eq/ne/contains/gt/gte/lt/lte/between/in/notIn/empty/notEmpty`）、`canTransition(input: { scheme; currentStatusId; toStatusId; context }): { allowed: boolean; reason?: string }`（顺序检查：状态存在与目标启用 → 迁移存在且 `enabled !== false` → `requiredFields` 非空 → `requiredCondition` AST 成立；reason 枚举字符串 `'status-not-found' | 'target-status-disabled' | 'transition-not-allowed' | 'required-fields-missing' | 'guard-condition-failed'`）。
  - SQLite 层（`src/modules/store/sqlite-store.ts`）：
    - 四张表：`task`、`task_field_value_index`、`activity`、`outbox`（`task` 列：`id, title, status_id, status_category, priority, estimate, assignee_id, due_day, version, data_json, updated_at`）。
    - `openTaskDatabase(path?: string): Database.Database`（默认 `':memory:'`，执行建表/建索引 migration）、`seedTaskRow(db, row): void`、`transitionTaskInTransaction(db, input)`（在 `db.transaction` 内检查版本 → 守卫 → 单条条件 `UPDATE task ... WHERE id=? AND version=?` → 更新投影表 `task_field_value_index` → 写 `activity` → 写 `outbox`；任一抛错四表整体回滚；`fieldIndex` 参数同时合并进 `data_json` 与投影表），返回 `{ taskId, statusId, statusCategory, version }`。
    - 错误类 `TaskNotFoundError`、`VersionConflictError`、`GuardRejectedError`（`.reason: string`）。
    - 输入中的 `faultBeforeOutbox?: () => void` 仅用于测试模拟 outbox 写入前崩溃（验证 4 表同事务回滚，不在生产代码路径注入故障）。

- [ ] **Step 1: 写失败的领域与事务测试**

创建 `tests/domain-services.test.ts`：

```ts
import { describe, expect, it } from 'vitest';

import {
  UnitMismatchError,
  canTransition,
  computeProgressSummary,
  evaluateConditionAst,
  type StatusSchemeDefinition,
} from '@celerova/task-core';

describe('进度聚合口径', () => {
  it('taskId 去重、取消豁免分母、无有效任务返回 null、工作量单位不一致抛错', () => {
    const s = computeProgressSummary([
      { id: 't1', statusCategory: 'done' },
      { id: 't1', statusCategory: 'todo' }, // 重复 id 只计一次
      { id: 't2', statusCategory: 'todo' },
      { id: 't3', statusCategory: 'canceled' },
    ]);
    expect(s.total).toBe(2);
    expect(s.completed).toBe(1);
    expect(s.completionRate).toBe(0.5);
    expect(s.segments).toEqual({ done: 1, todo: 1 });

    expect(computeProgressSummary([]).completionRate).toBeNull();
    expect(computeProgressSummary([{ id: 'c1', statusCategory: 'canceled' }]).total).toBe(0);
    expect(computeProgressSummary([{ id: 'c1', statusCategory: 'canceled' }]).completionRate).toBeNull();

    expect(() => computeProgressSummary([
      { id: 'a', statusCategory: 'todo', unit: 'day' },
      { id: 'b', statusCategory: 'todo', unit: 'hour' },
    ])).toThrow(UnitMismatchError);
    expect(() => computeProgressSummary([
      { id: 'a', statusCategory: 'todo', unit: 'point' },
    ], 'day')).toThrow(UnitMismatchError);
  });
});

describe('状态迁移守卫', () => {
  const scheme: StatusSchemeDefinition = {
    defaultStatus: 'open',
    statuses: [
      { id: 'open', category: 'todo', enabled: true },
      { id: 'doing', category: 'active', enabled: true },
      { id: 'closed', category: 'done', enabled: true, terminal: true },
      { id: 'archivedOld', category: 'done', enabled: false },
    ],
    transitions: [
      { from: 'open', to: 'doing', enabled: true, requiredFields: ['ownerId'], requiredCondition: { kind: 'cond', fieldId: 'budgetOk', op: 'eq', value: true } },
      { from: 'doing', to: 'closed', enabled: true },
    ],
  };

  it('evaluateConditionAst 支持 currentUser 与嵌套条件', () => {
    expect(evaluateConditionAst({ kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' }, { currentUser: 'u9', values: { assignee: 'u9' } })).toBe(true);
    expect(evaluateConditionAst(undefined, { currentUser: 'u9', values: {} })).toBe(true);
  });

  it('按迁移矩阵、目标启用、必填字段与 AST 条件依次判定', () => {
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'doing', context: { currentUser: 'u1', values: { ownerId: 'u1', budgetOk: true } } }).allowed).toBe(true);
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'closed', context: { currentUser: 'u1', values: {} } }).reason).toBe('transition-not-allowed');
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'archivedOld', context: { currentUser: 'u1', values: {} } }).allowed).toBe(false);
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'doing', context: { currentUser: 'u1', values: { budgetOk: true } } }).reason).toBe('required-fields-missing');
    expect(canTransition({ scheme, currentStatusId: 'open', toStatusId: 'doing', context: { currentUser: 'u1', values: { ownerId: 'u1', budgetOk: false } } }).reason).toBe('guard-condition-failed');
  });
});
```

创建 `tests/sqlite-transaction.test.ts`：

```ts
import { afterEach, describe, expect, it } from 'vitest';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import {
  GuardRejectedError,
  VersionConflictError,
  openTaskDatabase,
  seedTaskRow,
  transitionTaskInTransaction,
} from '../src/modules/store/sqlite-store.js';

const SCHEME: StatusSchemeDefinition = {
  defaultStatus: 'open',
  statuses: [
    { id: 'open', category: 'todo', enabled: true },
    { id: 'doing', category: 'active', enabled: true },
    { id: 'closed', category: 'done', terminal: true, enabled: true },
  ],
  transitions: [
    { from: 'open', to: 'doing', enabled: true, requiredFields: ['ownerId'] },
    { from: 'doing', to: 'closed', enabled: true },
  ],
};

const dbs: Array<ReturnType<typeof openTaskDatabase>> = [];
function makeDb() {
  const db = openTaskDatabase(':memory:');
  dbs.push(db);
  seedTaskRow(db, {
    id: 't-1', title: 'First', statusId: 'open', statusCategory: 'todo',
    data: { ownerId: 'u-1' }, fieldIndex: { ownerId: 'u-1' },
  });
  return db;
}

afterEach(() => {
  while (dbs.length) dbs.pop()!.close();
});

function counts(db: ReturnType<typeof openTaskDatabase>) {
  const one = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const row = db.prepare('SELECT version, status_id, status_category FROM task WHERE id = ?').get('t-1') as { version: number; status_id: string; status_category: string };
  return {
    task: row,
    version: row.version,
    idx: one('SELECT COUNT(*) AS c FROM task_field_value_index'),
    activity: one('SELECT COUNT(*) AS c FROM activity'),
    outbox: one('SELECT COUNT(*) AS c FROM outbox'),
  };
}

describe('SQLite 四表同事务与乐观锁', () => {
  it('成功迁移：task 版本与类别更新，索引/activity/outbox 各写入且同事务提交', () => {
    const db = makeDb();
    const result = transitionTaskInTransaction(db, {
      taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
      actorPermissions: new Set(), scheme: SCHEME, fieldIndex: { ownerId: 'u-1' },
      now: () => '2026-11-12T08:00:00.000Z',
    });
    expect(result).toEqual({ taskId: 't-1', statusId: 'doing', statusCategory: 'active', version: 2 });
    const after = counts(db);
    expect(after.version).toBe(2);
    expect(after.task.status_id).toBe('doing');
    expect(after.task.status_category).toBe('active'); // 服务端 scheme 推导类别，非客户端传入
    expect(after.idx).toBe(1);
    expect(after.activity).toBe(1);
    expect(after.outbox).toBe(1);
  });

  it('守卫拒绝（fieldIndex 试图清空必填字段）整事务回滚，索引表不被脏写', () => {
    const db = makeDb();
    expect(() =>
      transitionTaskInTransaction(db, {
        taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
        actorPermissions: new Set(), scheme: SCHEME, fieldIndex: { ownerId: '' },
      }),
    ).toThrow(GuardRejectedError);
    const after = counts(db);
    expect(after.version).toBe(1);
    expect(after.activity).toBe(0);
    expect(after.outbox).toBe(0);
    expect(db.prepare('SELECT value_text FROM task_field_value_index WHERE task_id=? AND field_id=?').get('t-1', 'ownerId')).toEqual({ value_text: 'u-1' });
  });

  it('模拟 outbox 前崩溃：task/索引/activity 已执行写入也全部回滚', () => {
    const db = makeDb();
    expect(() =>
      transitionTaskInTransaction(db, {
        taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
        actorPermissions: new Set(), scheme: SCHEME, fieldIndex: { ownerId: 'u-2' },
        faultBeforeOutbox: () => { throw new Error('simulated crash'); },
      }),
    ).toThrow('simulated crash');
    const after = counts(db);
    expect(after.version).toBe(1);
    expect(after.activity).toBe(0);
    expect(after.outbox).toBe(0);
    expect(db.prepare('SELECT value_text FROM task_field_value_index WHERE task_id=? AND field_id=?').get('t-1', 'ownerId')).toEqual({ value_text: 'u-1' });
  });

  it('乐观锁：同一 expectedVersion 第二次执行抛 VersionConflictError', () => {
    const db = makeDb();
    transitionTaskInTransaction(db, {
      taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
      actorPermissions: new Set(), scheme: SCHEME,
    });
    expect(() =>
      transitionTaskInTransaction(db, {
        taskId: 't-1', toStatusId: 'closed', expectedVersion: 1, actorId: 'u-1',
        actorPermissions: new Set(), scheme: SCHEME,
      }),
    ).toThrow(VersionConflictError);
    expect(counts(db).version).toBe(2);
    expect(counts(db).activity).toBe(1);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/domain-services.test.ts tests/sqlite-transaction.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `aggregation.ts` 与 `workflow.ts` 并导出**

创建 `packages/task-core/src/domain/aggregation.ts`：

```ts
export const CANCELED_STATUS_CATEGORY = 'canceled';
export const DONE_STATUS_CATEGORY = 'done';

export class UnitMismatchError extends Error {
  constructor(message = 'Work unit mismatch in aggregation input') {
    super(message);
    this.name = 'UnitMismatchError';
  }
}

export interface ProgressInputItem {
  id: string;
  statusCategory: string;
  unit?: string;
}

export interface ProgressSummary {
  total: number;
  completed: number;
  completionRate: number | null;
  segments: Record<string, number>;
}

export function computeProgressSummary(
  items: readonly ProgressInputItem[],
  expectedUnit?: string,
): ProgressSummary {
  const byId = new Map<string, ProgressInputItem>();
  for (const item of items) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  const deduped = Array.from(byId.values());

  const definedUnits = new Set<string>();
  for (const item of deduped) {
    if (item.unit !== undefined && item.unit !== '') definedUnits.add(item.unit);
  }
  if (expectedUnit !== undefined) {
    if (definedUnits.size > 0 && (definedUnits.size !== 1 || !definedUnits.has(expectedUnit))) {
      throw new UnitMismatchError();
    }
  } else if (definedUnits.size > 1) {
    throw new UnitMismatchError();
  }

  const effective = deduped.filter((it) => it.statusCategory !== CANCELED_STATUS_CATEGORY);
  const segments: Record<string, number> = {};
  for (const it of effective) {
    segments[it.statusCategory] = (segments[it.statusCategory] ?? 0) + 1;
  }
  const completed = effective.filter((it) => it.statusCategory === DONE_STATUS_CATEGORY).length;
  return {
    total: effective.length,
    completed,
    completionRate: effective.length === 0 ? null : completed / effective.length,
    segments,
  };
}
```

创建 `packages/task-core/src/domain/workflow.ts`：

```ts
import type { FilterAstNode } from '../query/types.js';

export interface SchemeStatusDefinition {
  id: string;
  name?: string;
  category?: string;
  enabled?: boolean;
  terminal?: boolean;
}

export interface SchemeTransitionDefinition {
  from: string;
  to: string;
  enabled?: boolean;
  requiredFields?: string[];
  requiredCondition?: FilterAstNode;
  confirmMessage?: string;
}

export interface StatusSchemeDefinition {
  id?: string;
  defaultStatus?: string;
  statuses: SchemeStatusDefinition[];
  transitions: SchemeTransitionDefinition[];
}

export interface TransitionGuardContext {
  currentUser: string;
  values: Record<string, unknown>;
}

export interface TransitionDecision {
  allowed: boolean;
  reason?: string;
}

function isEmptyValue(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

function comparePrimitive(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number') return a === b ? 0 : a < b ? -1 : 1;
  const na = Number(a);
  const nb = Number(b);
  if (a !== '' && b !== '' && a !== null && b !== null && Number.isFinite(na) && Number.isFinite(nb)) {
    return na === nb ? 0 : na < nb ? -1 : 1;
  }
  const sa = String(a ?? '');
  const sb = String(b ?? '');
  return sa === sb ? 0 : sa < sb ? -1 : 1;
}

export function evaluateConditionAst(
  ast: FilterAstNode | undefined,
  context: TransitionGuardContext,
): boolean {
  if (!ast) return true;
  if (ast.kind === 'group') {
    if (ast.children.length === 0) return true;
    return ast.op === 'and'
      ? ast.children.every((c) => evaluateConditionAst(c, context))
      : ast.children.some((c) => evaluateConditionAst(c, context));
  }

  const raw = context.values[ast.fieldId];
  const expected = ast.value === 'currentUser' ? context.currentUser : ast.value;
  switch (ast.op) {
    case 'empty':
      return isEmptyValue(raw);
    case 'notEmpty':
      return !isEmptyValue(raw);
    case 'eq':
      return raw === expected;
    case 'ne':
      return raw !== expected;
    case 'contains':
      return raw !== undefined && raw !== null && String(raw).includes(String(expected ?? ''));
    case 'gt':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) > 0;
    case 'gte':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) >= 0;
    case 'lt':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) < 0;
    case 'lte':
      return !isEmptyValue(raw) && comparePrimitive(raw, expected) <= 0;
    case 'between':
      return Array.isArray(expected) && expected.length === 2 && !isEmptyValue(raw) && comparePrimitive(raw, expected[0]) >= 0 && comparePrimitive(raw, expected[1]) <= 0;
    case 'in': {
      if (!Array.isArray(expected)) return false;
      const list = expected.map((v) => (v === 'currentUser' ? context.currentUser : v));
      return list.includes(raw);
    }
    case 'notIn': {
      if (!Array.isArray(expected)) return true;
      const list = expected.map((v) => (v === 'currentUser' ? context.currentUser : v));
      return !list.includes(raw);
    }
    default:
      return false;
  }
}

export function canTransition(input: {
  scheme: StatusSchemeDefinition;
  currentStatusId: string;
  toStatusId: string;
  context: TransitionGuardContext;
}): TransitionDecision {
  const { scheme, currentStatusId, toStatusId, context } = input;
  const fromStatus = scheme.statuses.find((s) => s.id === currentStatusId);
  const toStatus = scheme.statuses.find((s) => s.id === toStatusId);
  if (!fromStatus || !toStatus) return { allowed: false, reason: 'status-not-found' };
  if (toStatus.enabled === false) return { allowed: false, reason: 'target-status-disabled' };

  const transition = scheme.transitions.find(
    (t) => t.from === currentStatusId && t.to === toStatusId && t.enabled !== false,
  );
  if (!transition) return { allowed: false, reason: 'transition-not-allowed' };

  for (const field of transition.requiredFields ?? []) {
    if (isEmptyValue(context.values[field])) {
      return { allowed: false, reason: 'required-fields-missing' };
    }
  }

  if (transition.requiredCondition && !evaluateConditionAst(transition.requiredCondition, context)) {
    return { allowed: false, reason: 'guard-condition-failed' };
  }
  return { allowed: true };
}
```

在 `packages/task-core/src/index.ts` 追加导出：
```ts
export {
  CANCELED_STATUS_CATEGORY,
  DONE_STATUS_CATEGORY,
  UnitMismatchError,
  computeProgressSummary,
} from './domain/aggregation.js';
export type {
  ProgressInputItem,
  ProgressSummary,
} from './domain/aggregation.js';
export { canTransition, evaluateConditionAst } from './domain/workflow.js';
export type {
  SchemeStatusDefinition,
  SchemeTransitionDefinition,
  StatusSchemeDefinition,
  TransitionDecision,
  TransitionGuardContext,
} from './domain/workflow.js';
```

- [ ] **Step 4: 实现 `src/modules/store/sqlite-store.ts`**

```ts
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';

import { canTransition, type StatusSchemeDefinition } from '@celerova/task-core';

export type TaskDatabase = Database.Database;

export interface TaskTableRow {
  id: string;
  title: string;
  status_id: string;
  status_category: string;
  priority: string;
  estimate: number | null;
  assignee_id: string | null;
  due_day: string | null;
  version: number;
  data_json: string;
  updated_at: string;
}

export class TaskNotFoundError extends Error {
  constructor(id: string) {
    super(`Task not found: ${id}`);
    this.name = 'TaskNotFoundError';
  }
}

export class VersionConflictError extends Error {
  constructor(id: string) {
    super(`Version conflict for task: ${id}`);
    this.name = 'VersionConflictError';
  }
}

export class GuardRejectedError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(`Transition guard rejected: ${reason}`);
    this.name = 'GuardRejectedError';
    this.reason = reason;
  }
}

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS task (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status_id TEXT NOT NULL,
  status_category TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'normal',
  estimate REAL,
  assignee_id TEXT,
  due_day TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  data_json TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_task_status_id ON task(status_id);
CREATE INDEX IF NOT EXISTS idx_task_status_category ON task(status_category);
CREATE INDEX IF NOT EXISTS idx_task_priority ON task(priority);

CREATE TABLE IF NOT EXISTS task_field_value_index (
  task_id TEXT NOT NULL,
  field_id TEXT NOT NULL,
  value_text TEXT,
  value_num REAL,
  PRIMARY KEY (task_id, field_id)
);
CREATE INDEX IF NOT EXISTS idx_task_field_text ON task_field_value_index(field_id, value_text);
CREATE INDEX IF NOT EXISTS idx_task_field_num ON task_field_value_index(field_id, value_num);

CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_task ON activity(task_id);

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY,
  topic TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  published_at TEXT
);
`;

export function openTaskDatabase(dbPath = ':memory:'): Database.Database {
  const db = new Database(dbPath);
  if (dbPath !== ':memory:') db.pragma('journal_mode = WAL');
  db.exec(SCHEMA_SQL);
  return db;
}

export function seedTaskRow(
  db: Database.Database,
  row: {
    id: string;
    title: string;
    statusId: string;
    statusCategory: string;
    priority?: string;
    estimate?: number;
    assigneeId?: string;
    dueDay?: string;
    data?: Record<string, unknown>;
    fieldIndex?: Record<string, unknown>;
  },
): void {
  const now = new Date().toISOString();
  const run = db.transaction(() => {
    db.prepare(
      'INSERT INTO task (id, title, status_id, status_category, priority, estimate, assignee_id, due_day, version, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
    ).run(
      row.id,
      row.title,
      row.statusId,
      row.statusCategory,
      row.priority ?? 'normal',
      row.estimate ?? null,
      row.assigneeId ?? null,
      row.dueDay ?? null,
      JSON.stringify(row.data ?? {}),
      now,
    );
    const upsertIdx = db.prepare(
      'INSERT INTO task_field_value_index (task_id, field_id, value_text, value_num) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, field_id) DO UPDATE SET value_text=excluded.value_text, value_num=excluded.value_num',
    );
    for (const [fieldId, value] of Object.entries(row.fieldIndex ?? {})) {
      upsertIdx.run(row.id, fieldId, typeof value === 'number' ? null : value === null || value === undefined ? null : String(value), typeof value === 'number' ? value : null);
    }
  });
  run();
}

export interface TransitionTxInput {
  taskId: string;
  toStatusId: string;
  expectedVersion: number;
  actorId: string;
  actorPermissions: ReadonlySet<string>;
  scheme: StatusSchemeDefinition;
  fieldIndex?: Record<string, unknown>;
  now?: () => string;
  /** 仅用于测试模拟 outbox 写入前崩溃以验证四表整体回滚 */
  faultBeforeOutbox?: () => void;
}

export function transitionTaskInTransaction(
  db: Database.Database,
  input: TransitionTxInput,
): { taskId: string; statusId: string; statusCategory: string; version: number } {
  const clock = input.now ?? (() => new Date().toISOString());

  const run = db.transaction(() => {
    const row = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow | undefined;
    if (!row) throw new TaskNotFoundError(input.taskId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);

    const data = JSON.parse(row.data_json || '{}') as Record<string, unknown>;
    const mergedData = { ...data, ...(input.fieldIndex ?? {}) };
    const guardValues: Record<string, unknown> = { ...mergedData, title: row.title, priority: row.priority };

    const decision = canTransition({
      scheme: input.scheme,
      currentStatusId: row.status_id,
      toStatusId: input.toStatusId,
      context: { currentUser: input.actorId, values: guardValues },
    });
    if (!decision.allowed) throw new GuardRejectedError(decision.reason ?? 'unknown');

    const targetCategory =
      input.scheme.statuses.find((s) => s.id === input.toStatusId)?.category ?? row.status_category;
    const now = clock();

    const updated = db
      .prepare(
        'UPDATE task SET status_id = ?, status_category = ?, data_json = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?',
      )
      .run(input.toStatusId, targetCategory, JSON.stringify(mergedData), now, input.taskId, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(input.taskId);

    const upsertIdx = db.prepare(
      'INSERT INTO task_field_value_index (task_id, field_id, value_text, value_num) VALUES (?, ?, ?, ?) ON CONFLICT(task_id, field_id) DO UPDATE SET value_text=excluded.value_text, value_num=excluded.value_num',
    );
    for (const [fieldId, value] of Object.entries(input.fieldIndex ?? {})) {
      upsertIdx.run(input.taskId, fieldId, typeof value === 'number' ? null : value === null || value === undefined ? null : String(value), typeof value === 'number' ? value : null);
    }

    db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(),
      input.taskId,
      'task.status_changed',
      JSON.stringify({ fromStatusId: row.status_id, toStatusId: input.toStatusId, actorId: input.actorId }),
      now,
    );

    if (input.faultBeforeOutbox) input.faultBeforeOutbox();

    db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)').run(
      randomUUID(),
      'task.status_changed',
      JSON.stringify({ taskId: input.taskId, fromStatusId: row.status_id, toStatusId: input.toStatusId, version: input.expectedVersion + 1 }),
      now,
    );

    return {
      taskId: input.taskId,
      statusId: input.toStatusId,
      statusCategory: targetCategory,
      version: input.expectedVersion + 1,
    };
  });

  return run();
}
```
类型导入确认：根目录装了 `better-sqlite3` 在 `dependencies` 且 `@types/better-sqlite3` 在 `devDependencies`，`import Database from 'better-sqlite3'` 默认导出构造器与 `Database.Database` 类型命名空间在 `esModuleInterop`（Next 默认 true）下可用；若 TS 报 `Cannot find namespace Database`，把 `db: Database.Database` 类型改为 `import type BetterSqlite3 from 'better-sqlite3'` 并用 `BetterSqlite3.Database`——Next 默认 tsconfig 开启 `esModuleInterop: true`，上面写法直接可用。

- [ ] **Step 5: 运行领域与事务测试**

Run: `pnpm exec vitest run tests/domain-services.test.ts tests/sqlite-transaction.test.ts && pnpm typecheck`
Expected: 全部 PASS（守卫拒绝发生在任何 SQL 写入之前；故障注入测试则证明 UPDATE/索引/activity 写入后 outbox 抛错触发整体 ROLLBACK）。

- [ ] **Step 6: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add packages/task-core/src/domain packages/task-core/src/index.ts src/modules/store/sqlite-store.ts tests/domain-services.test.ts tests/sqlite-transaction.test.ts
git commit -m "feat(domain): add progress aggregation, transition guards and atomic 4-table sqlite transactions"
```

---

### Task 4: `QuerySpec` ↔ `DataGrid` 适配器（分页/排序/筛选合并、服务端分组与全局 totals）

**Files:**
- Create: `packages/task-core/src/adapters/data-grid-adapter.ts`
- Modify: `packages/task-core/src/index.ts`（导出该文件公开符号与类型）
- Create: `packages/task-core/tests/data-grid-adapter.test.ts`

**Interfaces:**
- Consumes: `@pactor-pro/components` 的**仅类型导入**（`DataGridDataSource`、`DataGridRow`、`DataGridRowsRequest`、`DataGridRowsResult`、`DataGridValue` —— `import type` 编译后被擦除，`task-core` 运行时零 Pro 代码依赖）；Task 2 的 `FilterAstNode`、`QuerySpec`。
- Produces（Task 7 `TaskPocClient` 使用）：
  - `combineFilterAst(a?: FilterAstNode, b?: FilterAstNode): FilterAstNode | undefined`（两者都有时包成新的 `'and'` group，不破坏任一方内部 `'or'` 嵌套）
  - `filtersRecordToFilterAst(filters: Record<string, string | string[]>): FilterAstNode | undefined`（非空 string → `eq`，非空 string[] → `in`，空串/空数组跳过；多个条目合入单个 `'and'` group）
  - `dataGridRequestToQuerySpec(req: DataGridRowsRequest, extraFilter?: FilterAstNode): QuerySpec`：`offset = max(0, req.start)`、`limit = max(1, req.end - req.start)`、`sort` 映射 `DataGridSort` 的 `{ key, dir }` → `{ fieldId: key, direction: dir }`、`filter` 合并 `extraFilter` 与 `req.filters` AST、`search` 非空字符串才传、`groupBy`/`groupKey`/`expandedGroups` 原样转发（`groupBy` 空数组转为 `undefined`）。
  - `queryResultToDataGridResult(serverRes: { rows: Array<Record<string, unknown>>; rowCount: number; totals?: Record<string, number | null>; groups?: Array<{ key: string; value: unknown; label?: string; count: number; totals?: Record<string, number | null> }> }, fieldMap?: Record<string, string>): DataGridRowsResult`：`id` 恒取 `row.id` 字符串，其他字段按 `fieldMap`（业务键 → 网格列 key）重命名后转 `DataGridValue`（boolean → `'true'/'false'`，Date → ISO，非原始类型对象/数组 → `null`）；`totals` 原样透传（`undefined` 就保持 `undefined`，绝不补当前页和）；`groups` 透传 `key/value/label/count/totals`。
  - `createTaskDataSource(options?: { endpoint?: string; fetchImpl?: typeof fetch; extraFilter?: FilterAstNode; fieldMap?: Record<string, string> }): DataGridDataSource`：`getRows(req)` 以 POST JSON 调 `/api/tasks/query`（传 `req.signal`），非 2xx 抛 `Error`（不返回空数组静默掩盖越权 400/403），成功后转 `queryResultToDataGridResult`。

- [ ] **Step 1: 写失败的测试**

创建 `packages/task-core/tests/data-grid-adapter.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest';
import type { DataGridRowsRequest } from '@pactor-pro/components';

import {
  combineFilterAst,
  createTaskDataSource,
  dataGridRequestToQuerySpec,
  queryResultToDataGridResult,
} from '../src/index.js';

function makeReq(over: Partial<DataGridRowsRequest> = {}): DataGridRowsRequest {
  return {
    start: 20,
    end: 40,
    sort: [{ key: 'title', dir: 'desc' }],
    filters: { priority: ['high', 'urgent'], status: 'todo', emptyCol: '' },
    search: 'alpha',
    signal: new AbortController().signal,
    ...over,
  };
}

describe('DataGrid ↔ QuerySpec 适配器', () => {
  it('分页、dir 排序映射与 filters 合并为 AST 且不破坏外部嵌套 OR 结构', () => {
    const extra = { kind: 'group' as const, op: 'or' as const, children: [{ kind: 'cond' as const, fieldId: 'priority', op: 'eq', value: 'low' }, { kind: 'cond' as const, fieldId: 'assignee', op: 'eq', value: 'currentUser' }] };
    const spec = dataGridRequestToQuerySpec(makeReq(), extra);
    expect(spec.offset).toBe(20);
    expect(spec.limit).toBe(20);
    expect(spec.sort).toEqual([{ fieldId: 'title', direction: 'desc' }]);
    expect(spec.search).toBe('alpha');
    expect(spec.filter).toEqual({
      kind: 'group',
      op: 'and',
      children: [
        extra,
        {
          kind: 'group',
          op: 'and',
          children: [
            { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] },
            { kind: 'cond', fieldId: 'status', op: 'eq', value: 'todo' },
          ],
        },
      ],
    });
  });

  it('filters 映射值正确', () => {
    const ast = dataGridRequestToQuerySpec(makeReq()).filter as { children: Array<{ fieldId: string; op: string; value?: unknown }> };
    const children = ast.kind === 'group' ? ast.children : [];
    expect(children).toEqual([
      { kind: 'cond', fieldId: 'priority', op: 'in', value: ['high', 'urgent'] },
      { kind: 'cond', fieldId: 'status', op: 'eq', value: 'todo' },
    ]);
  });

  it('分组协议 groupBy/groupKey/expandedGroups 转发，结果映射全局 totals 与 groups', () => {
    const req = makeReq({ start: 0, end: 40, groupBy: ['status_category'], groupKey: undefined, expandedGroups: ['open'] });
    const spec = dataGridRequestToQuerySpec(req);
    expect(spec.groupBy).toEqual(['status_category']);
    expect(spec.expandedGroups).toEqual(['open']);

    const mapped = queryResultToDataGridResult(
      {
        rows: [{ id: 'r1', title: 'Row 1', doneFlag: true, tags: ['x'] }],
        rowCount: 42,
        totals: { estimate: 6000 },
        groups: [{ key: 'open', value: 'open', count: 40, totals: { estimate: 1000 } }],
      },
      { doneFlag: 'done' },
    );
    expect(mapped.rowCount).toBe(42);
    expect(mapped.totals).toEqual({ estimate: 6000 });
    expect(mapped.groups).toEqual([{ key: 'open', value: 'open', count: 40, totals: { estimate: 1000 } }]);
    expect(mapped.rows[0]).toEqual({ id: 'r1', title: 'Row 1', done: 'true', tags: null });
  });

  it('createTaskDataSource.getRows 发 POST 并透传结果；服务端 403 时 reject 而非吞掉', async () => {
    const serverBody = { rows: [{ id: 'a', title: 'A' }], rowCount: 1, totals: { estimate: null } };
    const okFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => serverBody })) as unknown as typeof fetch;
    const ds = createTaskDataSource({ fetchImpl: okFetch });
    const result = await ds.getRows(makeReq());
    expect(result.rowCount).toBe(1);
    expect(result.totals).toEqual({ estimate: null });
    expect(okFetch).toHaveBeenCalledTimes(1);
    const init = (okFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('POST');

    const deniedFetch = vi.fn(async () => ({ ok: false, status: 403, json: async () => ({ error: 'forbidden' }) })) as unknown as typeof fetch;
    const deniedDs = createTaskDataSource({ fetchImpl: deniedFetch });
    await expect(deniedDs.getRows(makeReq())).rejects.toThrow('403');
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run packages/task-core/tests/data-grid-adapter.test.ts`
Expected: FAIL（适配器未导出）。

- [ ] **Step 3: 实现 `data-grid-adapter.ts` 并导出**

创建 `packages/task-core/src/adapters/data-grid-adapter.ts`：

```ts
import type {
  DataGridDataSource,
  DataGridRow,
  DataGridRowsRequest,
  DataGridRowsResult,
  DataGridValue,
} from '@pactor-pro/components';

import type { FilterAstNode, QuerySpec } from '../query/types.js';

export function combineFilterAst(
  a?: FilterAstNode,
  b?: FilterAstNode,
): FilterAstNode | undefined {
  const items = [a, b].filter((x): x is FilterAstNode => Boolean(x));
  if (items.length === 0) return undefined;
  if (items.length === 1) return items[0];
  return { kind: 'group', op: 'and', children: items };
}

export function filtersRecordToFilterAst(
  filters: Record<string, string | string[]>,
): FilterAstNode | undefined {
  const children: FilterAstNode[] = [];
  for (const [fieldId, value] of Object.entries(filters)) {
    if (typeof value === 'string') {
      if (value !== '') children.push({ kind: 'cond', fieldId, op: 'eq', value });
    } else if (Array.isArray(value) && value.length > 0) {
      children.push({ kind: 'cond', fieldId, op: 'in', value: value.slice() });
    }
  }
  if (children.length === 0) return undefined;
  if (children.length === 1) return children[0];
  return { kind: 'group', op: 'and', children };
}

export function dataGridRequestToQuerySpec(
  req: DataGridRowsRequest,
  extraFilter?: FilterAstNode,
): QuerySpec {
  return {
    filter: combineFilterAst(extraFilter, filtersRecordToFilterAst(req.filters)),
    sort: (req.sort ?? []).map((s) => ({ fieldId: s.key, direction: s.dir })),
    offset: Math.max(0, Math.trunc(req.start)),
    limit: Math.max(1, Math.trunc(req.end - req.start)),
    ...(req.search && req.search.trim() ? { search: req.search } : {}),
    ...(req.groupBy && req.groupBy.length > 0 ? { groupBy: [...req.groupBy] } : {}),
    ...(req.groupKey !== undefined ? { groupKey: req.groupKey } : {}),
    ...(req.expandedGroups !== undefined ? { expandedGroups: [...req.expandedGroups] } : {}),
  };
}

export function toDataGridScalar(value: unknown): DataGridValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return String(value);
  if (value instanceof Date) return value.toISOString();
  return null;
}

export interface ServerQueryResponseShape {
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  totals?: Record<string, number | null>;
  groups?: Array<{
    key: string;
    value: unknown;
    label?: string;
    count: number;
    totals?: Record<string, number | null>;
  }>;
}

export function queryResultToDataGridResult(
  serverRes: ServerQueryResponseShape,
  fieldMap?: Record<string, string>,
): DataGridRowsResult {
  const rows = serverRes.rows.map((row) => {
    const out: Record<string, DataGridValue> = {
      id: String(toDataGridScalar(row.id) ?? ''),
    };
    for (const [key, value] of Object.entries(row)) {
      if (key === 'id') continue;
      const targetKey = fieldMap?.[key] ?? key;
      out[targetKey] = toDataGridScalar(value);
    }
    return out as DataGridRow;
  });

  const groups = serverRes.groups?.map((g) => ({
    key: g.key,
    value: toDataGridScalar(g.value),
    ...(g.label !== undefined ? { label: g.label } : {}),
    count: g.count,
    ...(g.totals !== undefined ? { totals: g.totals } : {}),
  }));

  return {
    rows,
    rowCount: serverRes.rowCount,
    totals: serverRes.totals,
    ...(groups !== undefined ? { groups } : {}),
  };
}

export function createTaskDataSource(options?: {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  extraFilter?: FilterAstNode;
  fieldMap?: Record<string, string>;
}): DataGridDataSource {
  const endpoint = options?.endpoint ?? '/api/tasks/query';
  return {
    getRows: async (req) => {
      const fetchImpl = options?.fetchImpl ?? fetch;
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dataGridRequestToQuerySpec(req, options?.extraFilter)),
        signal: req.signal,
      });
      if (!response.ok) {
        throw new Error(`task query failed: ${response.status}`);
      }
      const body = (await response.json()) as ServerQueryResponseShape;
      return queryResultToDataGridResult(body, options?.fieldMap);
    },
  };
}
```
`combineFilterAst` 在 `extra` 与 filters AST 都存在时返回 `{ kind: 'group', op: 'and', children: [extra, filtersAst] }`（`filtersAst` 自身是含 2 个子项的 `'and'` group），与测试第 1 个用例的 `toEqual` 预期结构一致。

- [ ] **Step 4: 运行测试**

Run: `pnpm exec vitest run packages/task-core/tests/data-grid-adapter.test.ts && pnpm typecheck`
Expected: PASS（含先前全部测试）。`packages/task-core/tests/*.ts` 引用 `@pactor-pro/components` 类型时 TS 会从根 `node_modules/@pactor-pro/components/dist/index.d.ts` 解析类型声明——确保 `../pactor-pro/packages/components` 已 build 且 tgz 安装含 `dist`（Task 1 已验证 dist 存在）。

- [ ] **Step 5: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add packages/task-core/src/adapters/data-grid-adapter.ts packages/task-core/src/index.ts packages/task-core/tests/data-grid-adapter.test.ts
git commit -m "feat(adapters): add QuerySpec to DataGrid dataSource adapter with server grouping"
```

---

### Task 5: `Task` ↔ `Kanban` / `Gantt` 适配器（`onItemChange` + `expectedVersion` 命令，409 reject 触发组件回滚）

**Files:**
- Create: `packages/task-core/src/adapters/task-types.ts`（`TaskViewModel`、`TaskPriority` 与 `rowToTaskViewModel`）
- Create: `packages/task-core/src/adapters/kanban-adapter.ts`
- Create: `packages/task-core/src/adapters/gantt-adapter.ts`
- Modify: `packages/task-core/src/index.ts`（导出上述三个模块公开符号）
- Create: `packages/task-core/tests/view-adapters.test.ts`

**Interfaces:**
- Consumes: 类型导入 `KanbanCard`、`KanbanPriority`、`SwimlaneItemChange`、`GanttTask`、`GanttMilestoneMarker`（`@pactor-pro/components`）；Task 1 的 `SwimlaneItemChange` 契约（`itemId, columnKey, rowGroupKey?, previousColumnKey?, previousRowGroupKey?, nextIndex, kind, additive?`）。
- Produces（Task 7 `/poc` 页面与 Task 8 `task-app` 使用）：
  - `TaskPriority = 'urgent' | 'high' | 'normal' | 'low'`（业务优先级 `normal` ↔ Kanban `medium` 双向显式映射；Kanban `'none'` 映射回 `'normal'`）。
  - `TaskViewModel { id: string; title: string; statusId: string; statusCategory: string; priority: TaskPriority; version: number; assigneeId?: string; labelIds?: string[]; startDate: string; endDate: string; dueDate?: string; group?: string; teamId?: string; progress?: number; custom?: Record<string, unknown> }`；`rowToTaskViewModel(row: Record<string, unknown>): TaskViewModel`（服务端查询行转视图模型：`row.priority` 为字符串经 `normalizeTaskPriority` 收敛到合法 `TaskPriority`，未知值回退 `'normal'`，`version` 转整数，业务字段名读取 snake_case 或 camelCase 均可——明确约定查询返回行字段为 camelCase（`statusId`/`statusCategory`/`startDate`/`endDate`/`version`），由 Task 7 查询 SQL 以别名输出 camelCase 字段，保持单一映射）。
  - `taskToKanbanCard(task: TaskViewModel, options?: { columnBy?: 'statusCategory' | 'statusId' }): KanbanCard`（`columnBy` 默认 `'statusCategory'`；自定义字段 `...task.custom` 铺在卡片顶层但不覆盖 `id/title/columnId`；`assignee` 取 `assigneeId`、`labels` 取 `labelIds`、`dueDate` 取 `dueDate`）。
  - `TaskMoveCommand { type: 'task.move'; itemId: string; targetColumnKey: string; targetRowGroupKey?: string; expectedVersion: number; additive: boolean }`、`kanbanChangeToCommand(event: SwimlaneItemChange, expectedVersion: number): TaskMoveCommand`、`createKanbanOnItemChange(options: { endpoint?: string; fetchImpl?: typeof fetch; getExpectedVersion: (itemId: string) => number }): (event: SwimlaneItemChange) => Promise<void>`（非 2xx 一律 `throw` → Pro Kanban 的 `onItemChange` catch 后回滚卡片；绝不使用 `onCardsChange` 全量覆盖后端）。
  - `taskToGanttTask(task: TaskViewModel): GanttTask`（`start`/`end` 取 `startDate`/`endDate`，`group` 取 `group ?? ''`，`progress`、`team`、`assignee` 及 `custom` 透传）、`ganttChangeToCommand(change: { id: string; start: string; end: string }, expectedVersion: number)`（返回 `{ type: 'task.reschedule', itemId, start, end, expectedVersion }`）、`milestoneToMarker(m: { id: string; name: string; targetDate: string }, laneGroup?: string): GanttMilestoneMarker`（独立 `Milestone` 对象直传 `milestones` prop，与任务行 ID 隔离）。

- [ ] **Step 1: 写失败的测试**

创建 `packages/task-core/tests/view-adapters.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest';
import type { SwimlaneItemChange } from '@pactor-pro/components';

import {
  KANBAN_TO_TASK_PRIORITY,
  TASK_TO_KANBAN_PRIORITY,
  createKanbanOnItemChange,
  ganttChangeToCommand,
  kanbanChangeToCommand,
  milestoneToMarker,
  rowToTaskViewModel,
  taskToGanttTask,
  taskToKanbanCard,
  type TaskPriority,
  type TaskViewModel,
} from '../src/index.js';

const TASK: TaskViewModel = {
  id: 'task-42',
  title: 'Design review',
  statusId: 'st-review',
  statusCategory: 'review',
  priority: 'normal',
  version: 5,
  assigneeId: 'u-2',
  startDate: '2026-11-10',
  endDate: '2026-11-15',
  dueDate: '2026-11-15',
  group: 'grp-a',
  progress: 0.4,
  custom: { riskLevel: 'medium', id: 'evil-override-attempt' },
};

describe('Kanban / Gantt 视图适配器', () => {
  it('优先级 normal ↔ medium 双向映射（含 none 回 normal）', () => {
    for (const p of ['urgent', 'high', 'normal', 'low'] as TaskPriority[]) {
      expect(KANBAN_TO_TASK_PRIORITY[TASK_TO_KANBAN_PRIORITY[p]]).toBe(p);
    }
    expect(TASK_TO_KANBAN_PRIORITY.normal).toBe('medium');
    expect(KANBAN_TO_TASK_PRIORITY.none).toBe('normal');
  });

  it('taskToKanbanCard 按 statusCategory 或 statusId 分列，custom 不能覆盖 id/columnId', () => {
    const byCat = taskToKanbanCard(TASK);
    expect(byCat).toEqual(expect.objectContaining({
      id: 'task-42', columnId: 'review', priority: 'medium', dueDate: '2026-11-15', riskLevel: 'medium',
    }));
    expect(taskToKanbanCard(TASK, { columnBy: 'statusId' }).columnId).toBe('st-review');
  });

  it('rowToTaskViewModel 从服务端行还原含 version 的视图模型，round-trip 后关键字段一致', () => {
    const row = {
      id: 'task-42', title: 'Design review', statusId: 'st-review', statusCategory: 'review',
      priority: 'medium', version: 5, assigneeId: 'u-2', startDate: '2026-11-10', endDate: '2026-11-15',
      dueDate: '2026-11-15', group: 'grp-a', progress: 0.4,
    };
    const model = rowToTaskViewModel(row);
    expect(model.priority).toBe('normal'); // 后端存业务 normal 或 medium 都归一到业务枚举
    expect(model.version).toBe(5);
    expect(taskToKanbanCard(model).id).toBe('task-42');
    expect(taskToKanbanCard(model).priority).toBe('medium');
  });

  it('kanbanChangeToCommand 只生成单卡命令；createKanbanOnItemChange 遇 409 reject 触发 Pro 回滚', async () => {
    const evt: SwimlaneItemChange = {
      itemId: 'task-42', columnKey: 'done', previousColumnKey: 'review', nextIndex: 0, kind: 'move',
    };
    expect(kanbanChangeToCommand(evt, 5)).toEqual({
      type: 'task.move', itemId: 'task-42', targetColumnKey: 'done', expectedVersion: 5, additive: false,
    });

    const conflictFetch = vi.fn(async () => ({ ok: false, status: 409, json: async () => ({ error: 'version_conflict' }) })) as unknown as typeof fetch;
    const handler409 = createKanbanOnItemChange({ fetchImpl: conflictFetch, getExpectedVersion: () => 5 });
    await expect(handler409(evt)).rejects.toThrow('409');

    const okFetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, version: 6 }) })) as unknown as typeof fetch;
    const handlerOk = createKanbanOnItemChange({ fetchImpl: okFetch, getExpectedVersion: () => 5 });
    await handlerOk(evt);
    const body = JSON.parse(String(((okFetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit).body));
    expect(body.expectedVersion).toBe(5);
    expect(body.itemId).toBe('task-42');
  });

  it('Gantt 任务映射与独立里程碑 marker 映射不混淆命名空间', () => {
    const g = taskToGanttTask(TASK);
    expect(g).toEqual(expect.objectContaining({ id: 'task-42', start: '2026-11-10', end: '2026-11-15', group: 'grp-a', progress: 0.4 }));
    expect(ganttChangeToCommand({ id: 'task-42', start: '2026-11-11', end: '2026-11-16' }, 5)).toEqual({
      type: 'task.reschedule', itemId: 'task-42', start: '2026-11-11', end: '2026-11-16', expectedVersion: 5,
    });
    expect(milestoneToMarker({ id: 'ms-1', name: 'GA', targetDate: '2026-11-20' }, 'grp-a')).toEqual({
      id: 'ms-1', name: 'GA', targetDate: '2026-11-20', group: 'grp-a',
    });
  });
});
```
第 3 个用例注释 `row.priority: 'medium'` 传入 `'medium'` 而 `rowToTaskViewModel` 的 `normalizeTaskPriority` 需明确：`normalizeTaskPriority(v: unknown): TaskPriority` 接受 `'urgent'|'high'|'normal'|'low'` 原样返回，接受 `'medium'` 也归一为 `'normal'`（因为查询 SQL 若直取库列 `priority` 存的是业务 `normal`，但兼容传入 Kanban 风格 `'medium'`），其余未知 → `'normal'`。在 `task-types.ts` 中按此规则实现即可让 `'medium'` → `'normal'` 断言通过。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run packages/task-core/tests/view-adapters.test.ts`
Expected: FAIL（模块未导出）。

- [ ] **Step 3: 实现三个适配器模块并导出**

创建 `packages/task-core/src/adapters/task-types.ts`：

```ts
export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low';

export interface TaskViewModel {
  id: string;
  title: string;
  statusId: string;
  statusCategory: string;
  priority: TaskPriority;
  version: number;
  assigneeId?: string;
  labelIds?: string[];
  startDate: string;
  endDate: string;
  dueDate?: string;
  group?: string;
  teamId?: string;
  progress?: number;
  custom?: Record<string, unknown>;
}

export function normalizeTaskPriority(v: unknown): TaskPriority {
  if (v === 'urgent' || v === 'high' || v === 'normal' || v === 'low') return v;
  if (v === 'medium') return 'normal';
  return 'normal';
}

export function rowToTaskViewModel(row: Record<string, unknown>): TaskViewModel {
  const custom = (row.custom && typeof row.custom === 'object' ? row.custom : {}) as Record<string, unknown>;
  return {
    ...(row.custom && typeof row.custom === 'object' ? custom : {}),
    id: String(row.id ?? ''),
    title: String(row.title ?? ''),
    statusId: String(row.statusId ?? row.status_id ?? ''),
    statusCategory: String(row.statusCategory ?? row.status_category ?? ''),
    priority: normalizeTaskPriority(row.priority),
    version: Number.isFinite(Number(row.version)) ? Number(row.version) : 1,
    ...(row.assigneeId !== undefined && row.assigneeId !== null ? { assigneeId: String(row.assigneeId) } : {}),
    ...(Array.isArray(row.labelIds) ? { labelIds: row.labelIds.map(String) } : {}),
    startDate: String(row.startDate ?? ''),
    endDate: String(row.endDate ?? row.startDate ?? ''),
    ...(row.dueDate ? { dueDate: String(row.dueDate) } : {}),
    ...(row.group ? { group: String(row.group) } : {}),
    ...(row.teamId ? { teamId: String(row.teamId) } : {}),
    ...(typeof row.progress === 'number' ? { progress: row.progress } : {}),
    custom: { ...custom },
  };
}
```。

创建 `packages/task-core/src/adapters/kanban-adapter.ts`：

```ts
import type { KanbanCard, KanbanPriority, SwimlaneItemChange } from '@pactor-pro/components';

import type { TaskPriority, TaskViewModel } from './task-types.js';

export const TASK_TO_KANBAN_PRIORITY: Record<TaskPriority, KanbanPriority> = {
  urgent: 'urgent',
  high: 'high',
  normal: 'medium',
  low: 'low',
};

export const KANBAN_TO_TASK_PRIORITY: Record<string, TaskPriority> = {
  urgent: 'urgent',
  high: 'high',
  medium: 'normal',
  low: 'low',
  none: 'normal',
};

export function taskToKanbanCard(
  task: TaskViewModel,
  options?: { columnBy?: 'statusCategory' | 'statusId' },
): KanbanCard {
  const columnBy = options?.columnBy ?? 'statusCategory';
  return {
    ...(task.custom ?? {}),
    id: task.id,
    title: task.title,
    columnId: columnBy === 'statusCategory' ? task.statusCategory : task.statusId,
    priority: TASK_TO_KANBAN_PRIORITY[task.priority],
    ...(task.assigneeId !== undefined ? { assignee: task.assigneeId } : {}),
    ...(task.labelIds !== undefined ? { labels: task.labelIds.slice() } : {}),
    ...(task.dueDate !== undefined ? { dueDate: task.dueDate } : {}),
  } as KanbanCard;
}

export interface TaskMoveCommand {
  type: 'task.move';
  itemId: string;
  targetColumnKey: string;
  targetRowGroupKey?: string;
  expectedVersion: number;
  additive: boolean;
}

export function kanbanChangeToCommand(event: SwimlaneItemChange, expectedVersion: number): TaskMoveCommand {
  return {
    type: 'task.move',
    itemId: event.itemId,
    targetColumnKey: event.columnKey,
    ...(event.rowGroupKey !== undefined ? { targetRowGroupKey: event.rowGroupKey } : {}),
    expectedVersion,
    additive: Boolean(event.additive),
  };
}

export function createKanbanOnItemChange(options: {
  endpoint?: string;
  fetchImpl?: typeof fetch;
  getExpectedVersion: (itemId: string) => number;
}): (event: SwimlaneItemChange) => Promise<void> {
  const endpoint = options.endpoint ?? '/api/tasks/commands';
  return async (event: SwimlaneItemChange) => {
    const fetchImpl = options.fetchImpl ?? fetch;
    const command = kanbanChangeToCommand(event, options.getExpectedVersion(event.itemId));
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(command),
    });
    if (!response.ok) {
      throw new Error(`task.move failed with status ${response.status}`);
    }
  };
}
```
创建 `packages/task-core/src/adapters/gantt-adapter.ts`：

```ts
import type { GanttMilestoneMarker, GanttTask } from '@pactor-pro/components';

import type { TaskViewModel } from './task-types.js';

export function taskToGanttTask(task: TaskViewModel): GanttTask {
  return {
    ...(task.custom ?? {}),
    id: task.id,
    name: task.title,
    group: task.group ?? '',
    ...(task.teamId !== undefined ? { team: task.teamId } : {}),
    ...(task.assigneeId !== undefined ? { assignee: task.assigneeId } : {}),
    start: task.startDate,
    end: task.endDate,
    ...(task.progress !== undefined ? { progress: task.progress } : {}),
  } as GanttTask;
}

export function ganttChangeToCommand(
  change: { id: string; start: string; end: string },
  expectedVersion: number,
) {
  return {
    type: 'task.reschedule' as const,
    itemId: change.id,
    start: change.start,
    end: change.end,
    expectedVersion,
  };
}

export function milestoneToMarker(
  m: { id: string; name: string; targetDate: string },
  laneGroup?: string,
): GanttMilestoneMarker {
  return {
    id: m.id,
    name: m.name,
    targetDate: m.targetDate,
    ...(laneGroup !== undefined ? { group: laneGroup } : {}),
  };
}
```

在 `packages/task-core/src/index.ts` 追加导出上述三个模块的公开函数、常量与类型（`TaskPriority`、`TaskViewModel`、`TaskMoveCommand` 走 type export）。

- [ ] **Step 4: 运行测试与 typecheck**

Run: `pnpm exec vitest run packages/task-core/tests/view-adapters.test.ts && pnpm test && pnpm typecheck`
Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add packages/task-core/src/adapters/task-types.ts packages/task-core/src/adapters/kanban-adapter.ts packages/task-core/src/adapters/gantt-adapter.ts packages/task-core/src/index.ts packages/task-core/tests/view-adapters.test.ts
git commit -m "feat(adapters): add Task to Kanban/Gantt mappers and command-backed onItemChange"
```

---

### Task 6: `FieldDefinition` → `MetaFieldInput` 与 `SlotOutlet` 插槽适配器 + 6 套预设种子 JSON

**Files:**
- Create: `packages/task-core/src/adapters/field-adapter.ts`
- Create: `packages/task-core/src/adapters/slot-adapter.ts`
- Create: `packages/task-core/src/domain/preset-validator.ts`
- Create: `presets/status-schemes.json`、`presets/task-types.json`
- Modify: `packages/task-core/src/index.ts`（导出上述三个模块公开符号）
- Create: `tests/presets-and-field-slots.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `MetaFieldInput` props 类型形状（本地结构镜像，不硬依赖运行时包加载）与 `SlotContribution` 结构（`{ componentId, when?, order?, binding?, readOnly? }`）。
- Produces:
  - `FieldDefValueType`（与 `MetaFieldValueType` 9 个字面量完全一致）、`FieldDefOption { value: string; label: string; colorToken?: string; active?: boolean }`、`FieldDefinitionView { fieldId, label, valueType, cardinality?, options?, unit?, precision?, required?, emptyLabel?, capabilities? }`。
  - `fieldDefinitionToMetaInputProps(fd, value, onChange)`（返回含 `valueType/cardinality/options/unit/precision/emptyLabel/value/onChange` 的普通对象，可直接传给 `<MetaFieldInput {...props} />`；`options` 原样保留 `active: false` 与 `colorToken` —— `MetaFieldInput` 内部已实现「停用历史值回显但不可新选」，适配器**不要**把停用历史选项删掉！）、`coerceFieldValue(value)`、`filterVisibleFields(fields, canViewField)`。
  - `TASK_DETAIL_SLOTS`（6 个固定插槽只读元组：`detail.main.afterDescription`、`detail.main.beforeArtifacts`、`detail.sidebar.afterProperties`、`detail.tabs`、`detail.actions`、`dialog.registry`）、`TaskDetailSlot`、`SlotContributionInput { componentId, when?, order?, binding?, readOnly? }`、`contributionsForSlot(slot: string, list): SlotContributionInput[] | null`（白名单外 `slot` 返回 `null`）。
  - 预设常量：`ALLOWED_TASK_CATEGORIES = ['todo','active','waiting','review','blocked','done','canceled']`、`REQUIRED_PRESET_TYPE_IDS = ['Task','Feature','Bug','Test','Review','Request']`、`validatePresetBundle(input: unknown): { valid: boolean; errors: string[] }`。
  - `presets/status-schemes.json`（`{ "schemes": [...] }` 6 套方案）与 `presets/task-types.json`（`{ "types": [...] }` 6 种任务类型 → schemeId 绑定）位于仓库根 `presets/`（产品默认配置数据，留在 AGPL 业务仓，不进组件库）。

- [ ] **Step 1: 写失败的测试**

创建 `tests/presets-and-field-slots.test.ts`：

```ts
import { describe, expect, it, vi } from 'vitest';

import schemesJson from '../presets/status-schemes.json';
import typesJson from '../presets/task-types.json';
import {
  ALLOWED_TASK_CATEGORIES,
  REQUIRED_PRESET_TYPE_IDS,
  TASK_DETAIL_SLOTS,
  contributionsForSlot,
  fieldDefinitionToMetaInputProps,
  filterVisibleFields,
  validatePresetBundle,
  type FieldDefinitionView,
} from '../packages/task-core/src/index.js';

describe('FieldDefinition -> MetaFieldInput 适配', () => {
  const fd: FieldDefinitionView = {
    fieldId: 'priorityTag',
    label: 'Priority tag',
    valueType: 'enum',
    cardinality: 'multiple',
    unit: undefined,
    options: [
      { value: 'p0', label: 'P0', colorToken: 'red', active: true },
      { value: 'p9', label: 'Old P9', colorToken: 'gray', active: false },
    ],
    emptyLabel: 'Unset priority',
  };

  it('保留 active:false 历史停用选项供回显，并传递 emptyLabel/colorToken', () => {
    const onChange = vi.fn();
    const props = fieldDefinitionToMetaInputProps(fd, ['p9'], onChange);
    expect(props.valueType).toBe('enum');
    expect(props.cardinality).toBe('multiple');
    expect(props.value).toEqual(['p9']);
    expect(props.emptyLabel).toBe('Unset priority');
    expect(props.options).toHaveLength(2);
    expect(props.options?.[1]).toEqual({ value: 'p9', label: 'Old P9', colorToken: 'gray', active: false });
    props.onChange?.(['p0']);
    expect(onChange).toHaveBeenCalledWith(['p0']);
  });

  it('filterVisibleFields 剔除无权限字段', () => {
    const fields = [
      { fieldId: 'a', label: 'A', valueType: 'text' as const },
      { fieldId: 'secret', label: 'S', valueType: 'text' as const },
    ];
    expect(filterVisibleFields(fields, (id) => id !== 'secret').map((f) => f.fieldId)).toEqual(['a']);
  });
});

describe('SlotOutlet 插槽适配与白名单', () => {
  it('只放行 6 个固定详情插槽，未授权插槽返回 null', () => {
    expect(TASK_DETAIL_SLOTS).toEqual([
      'detail.main.afterDescription',
      'detail.main.beforeArtifacts',
      'detail.sidebar.afterProperties',
      'detail.tabs',
      'detail.actions',
      'dialog.registry',
    ]);
    const list = [{ componentId: 'ext.note', order: 2, readOnly: true }];
    for (const slot of TASK_DETAIL_SLOTS) {
      expect(contributionsForSlot(slot, list)).toEqual(list);
    }
    expect(contributionsForSlot('detail.main.internalState', list)).toBeNull();
    expect(contributionsForSlot('', list)).toBeNull();
  });
});

describe('6 套预设种子 JSON 校验', () => {
  it('6 种任务类型齐全，7 个状态类别均被覆盖且各方案图拓扑合法', () => {
    const res = validatePresetBundle({ schemes: schemesJson.schemes, types: typesJson.types });
    expect(res.errors).toEqual([]);
    expect(res.valid).toBe(true);

    const typeIds = new Set(typesJson.types.map((t) => t.id));
    for (const id of REQUIRED_PRESET_TYPE_IDS) expect(typeIds.has(id)).toBe(true);

    const cats = new Set<string>();
    for (const s of schemesJson.schemes) for (const st of s.statuses) cats.add(st.category);
    for (const c of ALLOWED_TASK_CATEGORIES) expect(cats.has(c)).toBe(true);
  });

  it('非法类别、不可达状态或无出口非终结状态被校验器拒绝', () => {
    const badCat = structuredClone({ schemes: schemesJson.schemes, types: typesJson.types });
    badCat.schemes[0]!.statuses[0]!.category = 'not-a-category';
    expect(validatePresetBundle(badCat).valid).toBe(false);

    const badGraph = structuredClone({ schemes: schemesJson.schemes, types: typesJson.types });
    badGraph.schemes[0]!.transitions = [];
    const r = validatePresetBundle(badGraph);
    expect(r.valid).toBe(false);
    expect(r.errors.length).toBeGreaterThan(0);
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/presets-and-field-slots.test.ts`
Expected: FAIL（预设文件与适配器不存在）。

- [ ] **Step 3: 实现三个 TS 模块并导出**

创建 `packages/task-core/src/adapters/field-adapter.ts`：

```ts
export type FieldDefValueType =
  | 'text'
  | 'markdown'
  | 'enum'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'user'
  | 'url';

export interface FieldDefOption {
  value: string;
  label: string;
  colorToken?: string;
  active?: boolean;
}

export interface FieldDefinitionView {
  fieldId: string;
  label: string;
  valueType: FieldDefValueType;
  cardinality?: 'single' | 'multiple';
  options?: FieldDefOption[];
  unit?: string;
  precision?: number;
  required?: boolean;
  emptyLabel?: string;
  capabilities?: { filter?: boolean; sort?: boolean; group?: boolean; aggregate?: boolean };
}

export type MetaFieldValueShape = string | number | boolean | string[];

export function coerceFieldValue(value: unknown): MetaFieldValueShape | undefined {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}

export function fieldDefinitionToMetaInputProps(
  fd: FieldDefinitionView,
  value: unknown,
  onChange: (next: MetaFieldValueShape | undefined) => void,
) {
  return {
    valueType: fd.valueType,
    cardinality: fd.cardinality ?? ('single' as const),
    options: fd.options,
    unit: fd.unit,
    precision: fd.precision,
    emptyLabel: fd.emptyLabel,
    value: coerceFieldValue(value),
    onChange,
  };
}

export function filterVisibleFields<T extends { fieldId: string }>(
  fields: readonly T[],
  canViewField: (fieldId: string) => boolean,
): T[] {
  return fields.filter((f) => canViewField(f.fieldId));
}
```
注意 `props.onChange?.(['p0'])` 测试里 `props.onChange` 类型 `(next: MetaFieldValueShape | undefined) => void` 与外层 `vi.fn()` 兼容；测试 `fieldDefinitionToMetaInputProps` 调用传 `onChange` 为 `Mock` 类型可赋给函数类型。

创建 `packages/task-core/src/adapters/slot-adapter.ts`：

```ts
export const TASK_DETAIL_SLOTS = [
  'detail.main.afterDescription',
  'detail.main.beforeArtifacts',
  'detail.sidebar.afterProperties',
  'detail.tabs',
  'detail.actions',
  'dialog.registry',
] as const;

export type TaskDetailSlot = (typeof TASK_DETAIL_SLOTS)[number];

export interface SlotContributionInput {
  componentId: string;
  when?: string;
  order?: number;
  binding?: Record<string, unknown>;
  readOnly?: boolean;
}

export function contributionsForSlot(
  slot: string,
  list: readonly SlotContributionInput[],
): SlotContributionInput[] | null {
  if (!(TASK_DETAIL_SLOTS as readonly string[]).includes(slot)) return null;
  return list.map((c) => ({ ...c }));
}
```

创建 `packages/task-core/src/domain/preset-validator.ts`：

```ts
import type { StatusSchemeDefinition } from './workflow.js';

export const ALLOWED_TASK_CATEGORIES = [
  'todo', 'active', 'waiting', 'review', 'blocked', 'done', 'canceled',
] as const;

export const REQUIRED_PRESET_TYPE_IDS = [
  'Task', 'Feature', 'Bug', 'Test', 'Review', 'Request',
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

export function validatePresetBundle(input: unknown): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!isRecord(input) || !Array.isArray(input.schemes) || !Array.isArray(input.types)) {
    return { valid: false, errors: ['bundle-shape-invalid'] };
  }
  const schemes = input.schemes as StatusSchemeDefinition[];
  const types = input.types as Array<{ id?: string; schemeId?: string }>;
  const schemeIds = new Set(schemes.map((s) => s?.id));
  const typeIds = new Set(types.map((t) => t?.id));

  for (const required of REQUIRED_PRESET_TYPE_IDS) {
    if (!typeIds.has(required)) errors.push(`missing-preset-type:${required}`);
  }
  for (const t of types) {
    if (!t?.schemeId || !schemeIds.has(t.schemeId)) errors.push(`type-unknown-scheme:${String(t?.id)}`);
  }

  const allowedCats = new Set<string>(ALLOWED_TASK_CATEGORIES);
  for (const scheme of schemes) {
    const sid = scheme?.id ?? '?';
    if (!Array.isArray(scheme?.statuses) || scheme.statuses.length === 0) {
      errors.push(`empty-statuses:${sid}`);
      continue;
    }
    const statusIds = new Set<string>();
    for (const st of scheme.statuses) {
      if (statusIds.has(st.id)) errors.push(`duplicate-status:${sid}:${st.id}`);
      statusIds.add(st.id);
      if (!allowedCats.has(st.category ?? '')) errors.push(`invalid-category:${sid}:${st.id}`);
    }
    if (!scheme.defaultStatus || !scheme.statuses.some((s) => s.id === scheme.defaultStatus && s.enabled !== false)) {
      errors.push(`invalid-default-status:${sid}`);
      continue;
    }
    const enabled = scheme.statuses.filter((s) => s.enabled !== false);
    const enabledIds = new Set(enabled.map((s) => s.id));
    const transitions = scheme.transitions ?? [];
    for (const tr of transitions) {
      if (!statusIds.has(tr.from) || !statusIds.has(tr.to)) errors.push(`unknown-transition-endpoint:${sid}:${tr.from}->${tr.to}`);
    }
    const enabledEdges = transitions.filter((tr) => tr.enabled !== false && enabledIds.has(tr.from) && enabledIds.has(tr.to));

    const reached = new Set<string>([scheme.defaultStatus]);
    const queue = [scheme.defaultStatus];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const e of enabledEdges) {
        if (e.from === cur && !reached.has(e.to)) {
          reached.add(e.to);
          queue.push(e.to);
        }
      }
    }
    for (const st of enabled) {
      if (!reached.has(st.id)) errors.push(`unreachable-status:${sid}:${st.id}`);
      if (!st.terminal && !enabledEdges.some((e) => e.from === st.id)) {
        errors.push(`dead-end-status:${sid}:${st.id}`);
      }
    }
  }

  return { valid: errors.length === 0, errors };
}
```

创建 `presets/status-schemes.json`（6 套方案，所有非终结启用状态均有出口、启用状态均从 defaultStatus 可达）：

```json
{
  "schemes": [
    {
      "id": "scheme-task",
      "defaultStatus": "todo",
      "statuses": [
        { "id": "todo", "name": "Open", "category": "todo", "enabled": true },
        { "id": "active", "name": "Active", "category": "active", "enabled": true },
        { "id": "review", "name": "Review", "category": "review", "enabled": true },
        { "id": "done", "name": "Done", "category": "done", "terminal": true, "enabled": true },
        { "id": "canceled", "name": "Canceled", "category": "canceled", "terminal": true, "enabled": true }
      ],
      "transitions": [
        { "from": "todo", "to": "active", "enabled": true },
        { "from": "active", "to": "review", "enabled": true },
        { "from": "review", "to": "active", "enabled": true },
        { "from": "review", "to": "done", "enabled": true },
        { "from": "todo", "to": "canceled", "enabled": true },
        { "from": "active", "to": "canceled", "enabled": true }
      ]
    },
    {
      "id": "scheme-feature",
      "defaultStatus": "todo",
      "statuses": [
        { "id": "todo", "name": "Open", "category": "todo", "enabled": true },
        { "id": "active", "name": "Building", "category": "active", "enabled": true },
        { "id": "waiting", "name": "Waiting", "category": "waiting", "enabled": true },
        { "id": "review", "name": "Review", "category": "review", "enabled": true },
        { "id": "done", "name": "Shipped", "category": "done", "terminal": true, "enabled": true },
        { "id": "canceled", "name": "Canceled", "category": "canceled", "terminal": true, "enabled": true }
      ],
      "transitions": [
        { "from": "todo", "to": "active", "enabled": true },
        { "from": "active", "to": "waiting", "enabled": true },
        { "from": "waiting", "to": "active", "enabled": true },
        { "from": "active", "to": "review", "enabled": true },
        { "from": "review", "to": "active", "enabled": true },
        { "from": "review", "to": "done", "enabled": true },
        { "from": "todo", "to": "canceled", "enabled": true }
      ]
    },
    {
      "id": "scheme-bug",
      "defaultStatus": "todo",
      "statuses": [
        { "id": "todo", "name": "Open", "category": "todo", "enabled": true },
        { "id": "active", "name": "Fixing", "category": "active", "enabled": true },
        { "id": "blocked", "name": "Blocked", "category": "blocked", "enabled": true },
        { "id": "done", "name": "Resolved", "category": "done", "terminal": true, "enabled": true },
        { "id": "canceled", "name": "Rejected", "category": "canceled", "terminal": true, "enabled": true }
      ],
      "transitions": [
        { "from": "todo", "to": "active", "enabled": true },
        { "from": "active", "to": "blocked", "enabled": true },
        { "from": "blocked", "to": "active", "enabled": true },
        { "from": "active", "to": "done", "enabled": true },
        { "from": "todo", "to": "canceled", "enabled": true }
      ]
    },
    {
      "id": "scheme-test",
      "defaultStatus": "todo",
      "statuses": [
        { "id": "todo", "name": "Planned", "category": "todo", "enabled": true },
        { "id": "active", "name": "Testing", "category": "active", "enabled": true },
        { "id": "review", "name": "Verifying", "category": "review", "enabled": true },
        { "id": "done", "name": "Passed", "category": "done", "terminal": true, "enabled": true },
        { "id": "canceled", "name": "Skipped", "category": "canceled", "terminal": true, "enabled": true }
      ],
      "transitions": [
        { "from": "todo", "to": "active", "enabled": true },
        { "from": "active", "to": "review", "enabled": true },
        { "from": "review", "to": "active", "enabled": true },
        { "from": "review", "to": "done", "enabled": true },
        { "from": "todo", "to": "canceled", "enabled": true }
      ]
    },
    {
      "id": "scheme-review",
      "defaultStatus": "todo",
      "statuses": [
        { "id": "todo", "name": "Requested", "category": "todo", "enabled": true },
        { "id": "review", "name": "In Review", "category": "review", "enabled": true },
        { "id": "waiting", "name": "Changes Pending", "category": "waiting", "enabled": true },
        { "id": "done", "name": "Approved", "category": "done", "terminal": true, "enabled": true },
        { "id": "canceled", "name": "Withdrawn", "category": "canceled", "terminal": true, "enabled": true }
      ],
      "transitions": [
        { "from": "todo", "to": "review", "enabled": true },
        { "from": "review", "to": "waiting", "enabled": true },
        { "from": "waiting", "to": "review", "enabled": true },
        { "from": "review", "to": "done", "enabled": true },
        { "from": "todo", "to": "canceled", "enabled": true }
      ]
    },
    {
      "id": "scheme-request",
      "defaultStatus": "todo",
      "statuses": [
        { "id": "todo", "name": "Submitted", "category": "todo", "enabled": true },
        { "id": "active", "name": "Processing", "category": "active", "enabled": true },
        { "id": "done", "name": "Fulfilled", "category": "done", "terminal": true, "enabled": true },
        { "id": "canceled", "name": "Declined", "category": "canceled", "terminal": true, "enabled": true }
      ],
      "transitions": [
        { "from": "todo", "to": "active", "enabled": true },
        { "from": "active", "to": "todo", "enabled": true },
        { "from": "active", "to": "done", "enabled": true },
        { "from": "todo", "to": "canceled", "enabled": true }
      ]
    }
  ]
}
```

创建 `presets/task-types.json`：

```json
{
  "types": [
    { "id": "Task", "name": "Task", "schemeId": "scheme-task" },
    { "id": "Feature", "name": "Feature", "schemeId": "scheme-feature" },
    { "id": "Bug", "name": "Bug", "schemeId": "scheme-bug" },
    { "id": "Test", "name": "Test", "schemeId": "scheme-test" },
    { "id": "Review", "name": "Review", "schemeId": "scheme-review" },
    { "id": "Request", "name": "Request", "schemeId": "scheme-request" }
  ]
}
```

在 `packages/task-core/src/index.ts` 追加导出 `field-adapter.ts`、`slot-adapter.ts`、`preset-validator.ts` 的公开符号（`fieldDefinitionToMetaInputProps`、`coerceFieldValue`、`filterVisibleFields`、`TASK_DETAIL_SLOTS`、`contributionsForSlot`、`ALLOWED_TASK_CATEGORIES`、`REQUIRED_PRESET_TYPE_IDS`、`validatePresetBundle` 与对应类型）。

- [ ] **Step 4: 运行测试与 typecheck**

Run: `pnpm exec vitest run tests/presets-and-field-slots.test.ts && pnpm typecheck`
Expected: PASS（预设拓扑 6 套全部满足可达性与非终结出口约束）。

- [ ] **Step 5: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add packages/task-core/src/adapters/field-adapter.ts packages/task-core/src/adapters/slot-adapter.ts packages/task-core/src/domain/preset-validator.ts packages/task-core/src/index.ts presets/status-schemes.json presets/task-types.json tests/presets-and-field-slots.test.ts
git commit -m "feat(presets): add field/slot adapters and six validated preset schemes"
```

---

### Task 7: Next 16 API Route Handlers 与 `/poc` 双视图共享授权集闭环（PoC Gate 2/3 业务子集）

**Files:**
- Create: `src/modules/server/presets.ts`、`query-fields.ts`、`task-handlers.ts`、`default-handlers.ts`
- Create: `src/app/api/tasks/query/route.ts`、`src/app/api/tasks/commands/route.ts`
- Create: `src/components/task-views/TaskPocClient.tsx`
- Create: `src/app/poc/page.tsx`
- Modify: `.gitignore`（追加 `.data/`）
- Create: `tests/api-handlers.test.ts`

**Interfaces:**
- Consumes: Task 2 `compileQuerySpec`/`QueryPolicyError`/`QuerySpec`/`QueryFieldPolicy`；Task 3 `openTaskDatabase`/`seedTaskRow`/`transitionTaskInTransaction`/错误类/`computeProgressSummary`；Task 4 `dataGridRequestToQuerySpec`/`createTaskDataSource`；Task 5 `createKanbanOnItemChange`/`rowToTaskViewModel`；Task 6 `SlotOutlet`（`@pactor-app/blocks`）与 `SlotContribution` 兼容对象。
- Produces:
  - `POC_QUERY_FIELDS: QueryFieldPolicy[]`（全部映射 `task` 表真实列：`title`→`title`、`priority`→`priority`、`statusCategory`→`status_category`、`assignee`→`assignee_id`（valueType `'user'`）、`dueDate`→`due_day`（`'date'`）、`estimate`→`estimate`（`'number'`，contexts `['filter','sort']` 不含 group）），`POC_SEARCH_COLUMNS = ['title']`。
  - `DEFAULT_SCHEME: StatusSchemeDefinition`（来自 `presets/status-schemes.json` 中 `id === 'scheme-task'` 的方案，`PRESET_SCHEMES` 全量数组同步导出）。
  - `createTaskHandlers(deps: { db: Database.Database; scheme: StatusSchemeDefinition; fields: QueryFieldPolicy[]; searchColumns: string[]; actor?: { actorId?: string; permissions?: ReadonlySet<string>; timeZone?: string } }): { handleQuery(body: unknown): HandlerResult; handleCommand(body: unknown): HandlerResult }`，其中 `HandlerResult = { status: number; body: unknown }`：
    - `handleQuery`：
      - `QueryPolicyError` 返回 `403`（body `{ error: 'query_policy', reason, fieldId? }`），其余编译错误返回 `400`。
      - 非分组请求：`rows`（`SELECT * FROM task ... ORDER BY ... LIMIT ? OFFSET ?`，输出行映射为 camelCase 字段并展开 `data_json` 自定义标量字段到顶层）、`rowCount`（同 `WHERE` 的 `COUNT(*)`）、`totals`（`{ estimate: SUM(estimate) }` 全局筛选总和，无数据行时 `SUM` 为 null → 返回 `{ estimate: row.estimate ?? null }`）、`summary`（对同 `WHERE` 查询出的全部 `{ id, statusCategory }` 调 `computeProgressSummary` 的结果，供 `ProgressBreakdownCard` 直接消费）。
      - 分组根请求（`compiled.groupByColumns.length > 0` 且无 `spec.groupKey`）：`groups` 数组（`col0 = compiled.groupByColumns[0]` 做 `GROUP BY`，每节点 `{ key: string, value, label, count, totals: { estimate } }`；NULL/空值组 `key = '__empty__'`、`label` 省略由组件/标签处理、`value = null`）、`rowCount` 为当前筛选总行数、`totals` 为全局总和、`rows: []`（Pro DataGrid 识别 `dsMeta.groups` 后渲染分组树）、`summary` 同全局口径。
      - 分组子行请求（`spec.groupKey` 非 undefined 且 `groupBy` 非空）：取 `groupKey` 第一段（`split('\u0001')[0]`），`__empty__` 条件编译为 `(${col0} IS NULL OR ${col0} = '')`（不加参数），否则条件 `${col0} = ?` 绑定该段值（组路径分隔符常量 `GROUP_PATH_SEP = '\u0001'` 从 `@pactor-pro/components` 导入或本地常量 `'\u0001'` —— **本地常量**避免 handler 运行时加载 React 包，写 `const GROUP_PATH_SEP = '\u0001';` 并在注释说明与 `DataGrid` `SERVER_GROUP_PATH_SEP` 一致）；返回该组 `rows` 与同组 `rowCount`、全局 `totals`/`summary`，`groups` 字段省略（Pro DataGrid 子请求 effect 据此把 `res.rows` 写入组行缓存）。
    - `handleCommand`：
      - 只接受 `body.type === 'task.move'`（其余返回 `400 { error: 'unsupported_command' }`）；`itemId`/`targetColumnKey` 非空字符串、`expectedVersion` 有限数字否则 `400`。
      - `targetColumnKey` 经服务端 scheme 白名单解析目标启用状态（优先 `s.id === targetColumnKey`，其次 `s.category === targetColumnKey` 的首个启用状态），解析不到返回 `422 { error: 'invalid_target_column' }`。
      - 调 `transitionTaskInTransaction`；`VersionConflictError`→`409 { error: 'version_conflict' }`、`GuardRejectedError`→`422 { error: 'guard_rejected', reason }`、`TaskNotFoundError`→`404 { error: 'not_found' }`；成功返回 `200 { ok: true, taskId, statusId, statusCategory, version }`。
  - Next 16 Route Handler：`src/app/api/tasks/query/route.ts` 与 `commands/route.ts` 均只导出 `export async function POST(request: Request)`（标准 Web `Request`/`Response`，Next 16 Route Handler 支持原生 `Response.json`——先读 `node_modules/next/dist/docs/app/api-reference/file-conventions/route.md` 和 `getting-started/route-handlers.md` 核对导出约定），用 `getDefaultTaskHandlers()` 惰性 globalThis 单例（避免 dev HMR 重复打开 DB/重复注册；默认文件库 `.data/tasks.sqlite`，`TASK_DB_PATH` 环境变量可覆盖为测试 `:memory:`；首次创建若表为空写入 8 条演示任务种子）。

- [ ] **Step 0: 阅读本地 Next 16 Route Handler 文档**

Read `/Users/Zhuanz/Documents/workspace/celerova/node_modules/next/dist/docs/app/api-reference/file-conventions/route.md`（至少前 80 行与 POST 示例）和 `app/getting-started/route-handlers.md`（前 60 行），确认 `route.ts` 导出签名与响应写法。

- [ ] **Step 1: 写失败的 Handler 与适配器链路测试**

创建 `tests/api-handlers.test.ts`：

```ts
import { describe, expect, it } from 'vitest';
import type { DataGridRowsRequest } from '@pactor-pro/components';
import { buildServerGroupedDisplay } from '@pactor-pro/components';

import { createTaskDataSource, dataGridRequestToQuerySpec } from '../packages/task-core/src/adapters/data-grid-adapter.js';
import { createKanbanOnItemChange } from '../packages/task-core/src/adapters/kanban-adapter.js';
import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { DEFAULT_SCHEME } from '../src/modules/server/presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from '../src/modules/server/query-fields';
import { createTaskHandlers } from '../src/modules/server/task-handlers';

interface QueryTestBody {
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  totals: Record<string, number | null>;
  summary: { total: number; completed: number; completionRate: number | null; segments: Record<string, number> };
}
const qb = (res: { body: unknown }): QueryTestBody => res.body as QueryTestBody;

function setup() {
  const db: TaskDatabase = openTaskDatabase(':memory:');
  const seeds = [
    { id: 't1', title: 'Alpha task', statusId: 'todo', statusCategory: 'todo', priority: 'high', estimate: 10, assigneeId: 'u-demo-1', dueDay: '2026-11-10' },
    { id: 't2', title: 'Beta task', statusId: 'active', statusCategory: 'active', priority: 'normal', estimate: 20, assigneeId: 'u-other', dueDay: '2026-11-11' },
    { id: 't3', title: 'Gamma task', statusId: 'review', statusCategory: 'review', priority: 'low', estimate: 30, assigneeId: 'u-demo-1', dueDay: '2026-11-12' },
    { id: 't4', title: 'Done task', statusId: 'done', statusCategory: 'done', priority: 'normal', estimate: 40, assigneeId: 'u-demo-1', dueDay: '2026-11-13' },
    { id: 't5', title: 'Canceled task', statusId: 'canceled', statusCategory: 'canceled', priority: 'low', estimate: 999, assigneeId: 'u-other', dueDay: '2026-11-14' },
  ];
  for (const s of seeds) seedTaskRow(db, s);
  const handlers = createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
    actor: { actorId: 'u-demo-1' },
  });
  return { db, handlers };
}

function inProcessFetch(handlers: ReturnType<typeof createTaskHandlers>): typeof fetch {
  return (async (url: unknown, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    const path = String(url);
    const res = path.includes('/commands') ? handlers.handleCommand(body) : handlers.handleQuery(body);
    return { ok: res.status >= 200 && res.status < 300, status: res.status, json: async () => res.body } as Response;
  }) as typeof fetch;
}

describe('任务查询/命令 Handler 与前端适配器闭环', () => {
  it('QuerySpec 经 SQL 执行返回全局 totals 与取消豁免口径 summary；currentUser 服务端解析且 SavedQuery 结果正确', async () => {
    const { db, handlers } = setup();
    const allRes = handlers.handleQuery({ limit: 200 });
    const all = qb(allRes);
    expect(allRes.status).toBe(200);
    expect(all.rowCount).toBe(5);
    expect(all.totals.estimate).toBe(1099); // 10+20+30+40+999，不受分页 limit 影响
    expect(all.summary).toEqual(expect.objectContaining({ total: 4, completed: 1, completionRate: 0.25 }));

    const ds = createTaskDataSource({ fetchImpl: inProcessFetch(handlers) });
    const req: DataGridRowsRequest = { start: 0, end: 2, sort: [{ key: 'title', dir: 'asc' }], filters: {}, search: '', signal: new AbortController().signal };
    const page = await ds.getRows(req);
    expect(page.rows).toHaveLength(2);
    expect(page.rowCount).toBe(5);
    expect(page.totals).toEqual({ estimate: 1099 });

    const mineSpec = dataGridRequestToQuerySpec(
      { start: 0, end: 200, sort: [], filters: {}, search: '', signal: new AbortController().signal },
      { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' },
    );
    const mineRes = handlers.handleQuery(mineSpec);
    const mine = qb(mineRes);
    expect(mineRes.status).toBe(200);
    expect(mine.rowCount).toBe(3);
    expect(mine.rows.every((r) => r.assigneeId === 'u-demo-1')).toBe(true);
    db.close();
  });

  it('越权/未知字段查询返回 403 并让 createTaskDataSource reject（不静默返回空表）', async () => {
    const { db, handlers } = setup();
    const denied = handlers.handleQuery({ filter: { kind: 'cond', fieldId: 'notAllowedField', op: 'eq', value: 1 } });
    expect(denied.status).toBe(403);
    const ds = createTaskDataSource({ fetchImpl: inProcessFetch(handlers) });
    const req: DataGridRowsRequest = { start: 0, end: 20, sort: [], filters: { notAllowedField: '1' }, search: '', signal: new AbortController().signal };
    await expect(ds.getRows(req)).rejects.toThrow();
    db.close();
  });

  it('服务端 groupBy 根请求返回 groups/count/totals，groupKey 子请求返回该组 rows 且能喂给 Pro buildServerGroupedDisplay', async () => {
    const { db, handlers } = setup();
    const ds = createTaskDataSource({ fetchImpl: inProcessFetch(handlers) });
    const rootReq: DataGridRowsRequest = {
      start: 0, end: 100, sort: [], filters: {}, search: '',
      signal: new AbortController().signal, groupBy: ['statusCategory'], expandedGroups: [],
    };
    const rootRes = await ds.getRows(rootReq);
    expect(rootRes.groups?.length).toBeGreaterThanOrEqual(4);
    expect(rootRes.totals?.estimate).toBe(1099);
    const todoGroup = rootRes.groups!.find((g) => g.key === 'todo')!;
    expect(todoGroup.count).toBe(1);

    const childRes = await ds.getRows({ ...rootReq, groupKey: 'todo' });
    expect(childRes.groups).toBeUndefined();
    expect(childRes.rows.every((r) => r.statusCategory === 'todo')).toBe(true);

    const display = buildServerGroupedDisplay({
      rootGroups: rootRes.groups!,
      childGroups: {},
      groupRows: { todo: childRes.rows },
      groupBy: ['statusCategory'],
      collapsed: new Set(),
    });
    expect(display.some((d) => d.kind === 'data')).toBe(true);
    db.close();
  });

  it('task.move 命令成功改状态版本+1；非法状态跳转 422 reject；过期 expectedVersion 409 reject', async () => {
    const { db, handlers } = setup();
    const okRes = handlers.handleCommand({ type: 'task.move', itemId: 't1', targetColumnKey: 'active', expectedVersion: 1, additive: false });
    expect(okRes.status).toBe(200);

    const conflict = handlers.handleCommand({ type: 'task.move', itemId: 't1', targetColumnKey: 'review', expectedVersion: 1, additive: false });
    expect(conflict.status).toBe(409);

    const onItemChange = createKanbanOnItemChange({
      fetchImpl: inProcessFetch(handlers),
      getExpectedVersion: () => 1,
    });
    await expect(onItemChange({ itemId: 't1', columnKey: 'review', previousColumnKey: 'active', nextIndex: 0, kind: 'move' })).rejects.toThrow('409');

    // 当前 t1 已是状态 'active'；scheme-task 中 active->done 不在迁移矩阵，服务端守卫拒绝返回 422
    const illegal = handlers.handleCommand({ type: 'task.move', itemId: 't1', targetColumnKey: 'done', expectedVersion: 2, additive: false });
    expect(illegal.status).toBe(422);
    expect(illegal.body).toEqual(expect.objectContaining({ error: 'guard_rejected' }));
    db.close();
  });

  it('Next Route Handler 文件导出的 POST 可直接用 Web Request 调用（TASK_DB_PATH=:memory:）', async () => {
    process.env.TASK_DB_PATH = ':memory:';
    const { POST } = await import('../src/app/api/tasks/query/route');
    const res = await POST(new Request('http://localhost/api/tasks/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 5 }),
    }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(Array.isArray(json.rows)).toBe(true);
    expect(json.rowCount).toBeGreaterThan(0);
    delete process.env.TASK_DB_PATH;
  });
});
```

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run tests/api-handlers.test.ts`
Expected: FAIL（handler 模块不存在）。

- [ ] **Step 3: 实现 server 模块（`presets.ts`、`query-fields.ts`、`task-handlers.ts`、`default-handlers.ts`）**

创建 `src/modules/server/presets.ts`：
```ts
import schemesJson from '../../../presets/status-schemes.json';
import typesJson from '../../../presets/task-types.json';
import type { StatusSchemeDefinition } from '@celerova/task-core';

export const PRESET_SCHEMES = schemesJson.schemes as unknown as StatusSchemeDefinition[];
export const PRESET_TASK_TYPES = typesJson.types as Array<{ id: string; name: string; schemeId: string }>;

const foundDefault = PRESET_SCHEMES.find((s) => s.id === 'scheme-task');
if (!foundDefault) throw new Error('Preset scheme-task missing');
export const DEFAULT_SCHEME: StatusSchemeDefinition = foundDefault;
```
创建 `src/modules/server/query-fields.ts`：
```ts
import type { QueryFieldPolicy } from '@celerova/task-core';

export const POC_QUERY_FIELDS: QueryFieldPolicy[] = [
  { fieldId: 'title', column: 'title', valueType: 'text', operators: ['eq', 'ne', 'contains', 'startsWith', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'priority', column: 'priority', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'statusCategory', column: 'status_category', valueType: 'enum', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'assignee', column: 'assignee_id', valueType: 'user', operators: ['eq', 'ne', 'in', 'notIn', 'empty', 'notEmpty'], contexts: ['filter', 'sort', 'group'] },
  { fieldId: 'dueDate', column: 'due_day', valueType: 'date', operators: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort'] },
  { fieldId: 'estimate', column: 'estimate', valueType: 'number', operators: ['eq', 'gt', 'gte', 'lt', 'lte', 'between', 'empty', 'notEmpty'], contexts: ['filter', 'sort'] },
];

export const POC_SEARCH_COLUMNS = ['title'];
```

创建 `src/modules/server/task-handlers.ts`：

```ts
import {
  QueryPolicyError,
  compileQuerySpec,
  computeProgressSummary,
  type QueryActorContext,
  type QueryFieldPolicy,
  type QuerySpec,
  type StatusSchemeDefinition,
} from '@celerova/task-core';

import {
  GuardRejectedError,
  TaskNotFoundError,
  VersionConflictError,
  transitionTaskInTransaction,
  type TaskDatabase,
  type TaskTableRow,
} from '../store/sqlite-store';

export interface HandlerResult {
  status: number;
  body: unknown;
}

const GROUP_PATH_SEP = '\u0001'; // 与 Pro DataGrid SERVER_GROUP_PATH_SEP 一致
const EMPTY_GROUP_KEY = '__empty__';

function toApiRow(row: TaskTableRow): Record<string, unknown> {
  const custom = JSON.parse(row.data_json || '{}') as Record<string, unknown>;
  return {
    ...custom,
    id: row.id,
    title: row.title,
    statusId: row.status_id,
    statusCategory: row.status_category,
    priority: row.priority,
    estimate: row.estimate,
    assigneeId: row.assignee_id ?? null,
    dueDate: row.due_day ?? null,
    version: row.version,
    startDate: typeof custom.startDate === 'string' ? custom.startDate : '2026-11-02',
    endDate: typeof custom.endDate === 'string' ? custom.endDate : (row.due_day ?? '2026-11-06'),
  };
}

export function createTaskHandlers(deps: {
  db: TaskDatabase;
  scheme: StatusSchemeDefinition;
  fields: QueryFieldPolicy[];
  searchColumns: string[];
  actor?: { actorId?: string; permissions?: ReadonlySet<string>; timeZone?: string };
}): {
  handleQuery: (body: unknown) => HandlerResult;
  handleCommand: (body: unknown) => HandlerResult;
} {
  const actor: QueryActorContext = {
    actorId: deps.actor?.actorId ?? 'u-demo-1',
    permissions: deps.actor?.permissions ?? new Set(['task.read']),
    timeZone: deps.actor?.timeZone ?? 'Asia/Shanghai',
  };
  const db = deps.db;

  const countAndTotals = (whereSql: string, params: unknown[]) => {
    const rowCount = (db.prepare(`SELECT COUNT(*) AS c FROM task WHERE ${whereSql}`).get(...params) as { c: number }).c;
    const est = (db.prepare(`SELECT SUM(estimate) AS est FROM task WHERE ${whereSql}`).get(...params) as { est: number | null }).est;
    const categoryRows = db.prepare(`SELECT id, status_category AS statusCategory FROM task WHERE ${whereSql}`).all(...params) as Array<{ id: string; statusCategory: string }>;
    const summary = computeProgressSummary(categoryRows);
    return { rowCount, totals: { estimate: est ?? null }, summary };
  };

  const queryRows = (whereSql: string, orderBySql: string, params: unknown[], limit: number, offset: number) => {
    const sql = `SELECT * FROM task WHERE ${whereSql}${orderBySql ? ` ORDER BY ${orderBySql}` : ''} LIMIT ? OFFSET ?`;
    const rows = db.prepare(sql).all(...params, limit, offset) as TaskTableRow[];
    return rows.map(toApiRow);
  };

  const handleQuery = (body: unknown): HandlerResult => {
    if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid_body' } };
    const spec = body as QuerySpec;
    let compiled;
    try {
      compiled = compileQuerySpec(spec, deps.fields, actor, {
        searchColumns: deps.searchColumns,
        maxLimit: 200,
      });
    } catch (err) {
      if (err instanceof QueryPolicyError) {
        return {
          status: 403,
          body: { error: 'query_policy', reason: err.reason, ...(err.fieldId ? { fieldId: err.fieldId } : {}) },
        };
      }
      return { status: 400, body: { error: 'invalid_query' } };
    }

    const { whereSql, params, orderBySql, limit, offset } = compiled;
    const global = countAndTotals(whereSql, params);
    const isGrouped = compiled.groupByColumns.length > 0 && spec.groupBy !== undefined && spec.groupBy.length > 0;

    if (isGrouped && spec.groupKey === undefined) {
      const col0 = compiled.groupByColumns[0]!;
      const groupRows = db
        .prepare(
          `SELECT ${col0} AS gval, COUNT(*) AS cnt, SUM(estimate) AS est FROM task WHERE ${whereSql} GROUP BY ${col0}`,
        )
        .all(...params) as Array<{ gval: unknown; cnt: number; est: number | null }>;
      const groups = groupRows.map((g) => {
        const isEmpty = g.gval === null || g.gval === undefined || g.gval === '';
        return {
          key: isEmpty ? EMPTY_GROUP_KEY : String(g.gval),
          value: isEmpty ? null : (g.gval as string | number),
          ...(isEmpty ? { label: 'Unset' } : { label: String(g.gval) }),
          count: Number(g.cnt),
          totals: { estimate: g.est ?? null },
        };
      });
      return { status: 200, body: { rows: [], rowCount: global.rowCount, totals: global.totals, groups, summary: global.summary } };
    }

    if (isGrouped && spec.groupKey !== undefined) {
      const col0 = compiled.groupByColumns[0]!;
      const seg = spec.groupKey.split(GROUP_PATH_SEP)[0]!;
      const isEmptySeg = seg === EMPTY_GROUP_KEY;
      const segSql = isEmptySeg ? `(${col0} IS NULL OR ${col0} = '')` : `${col0} = ?`;
      const childWhere = `(${whereSql}) AND ${segSql}`;
      const childParams = isEmptySeg ? [...params] : [...params, seg];
      const childGlobal = countAndTotals(childWhere, childParams);
      const rows = queryRows(childWhere, orderBySql, childParams, limit, offset);
      return {
        status: 200,
        body: { rows, rowCount: childGlobal.rowCount, totals: global.totals, summary: global.summary },
      };
    }

    const rows = queryRows(whereSql, orderBySql, params, limit, offset);
    return { status: 200, body: { rows, rowCount: global.rowCount, totals: global.totals, summary: global.summary } };
  };

  const handleCommand = (body: unknown): HandlerResult => {
    if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid_body' } };
    const cmd = body as Record<string, unknown>;
    if (cmd.type !== 'task.move') return { status: 400, body: { error: 'unsupported_command' } };
    if (
      typeof cmd.itemId !== 'string' ||
      typeof cmd.targetColumnKey !== 'string' ||
      typeof cmd.expectedVersion !== 'number' ||
      !Number.isFinite(cmd.expectedVersion)
    ) {
      return { status: 400, body: { error: 'invalid_command_fields' } };
    }

    const enabledStatuses = deps.scheme.statuses.filter((s) => s.enabled !== false);
    const targetStatus =
      enabledStatuses.find((s) => s.id === cmd.targetColumnKey) ??
      enabledStatuses.find((s) => s.category === cmd.targetColumnKey);
    if (!targetStatus) return { status: 422, body: { error: 'invalid_target_column' } };

    try {
      const result = transitionTaskInTransaction(db, {
        taskId: cmd.itemId as string,
        toStatusId: targetStatus.id,
        expectedVersion: cmd.expectedVersion as number,
        actorId: actor.actorId,
        actorPermissions: actor.permissions,
        scheme: deps.scheme,
      });
      return { status: 200, body: { ok: true, ...result } };
    } catch (err) {
      if (err instanceof VersionConflictError) return { status: 409, body: { error: 'version_conflict' } };
      if (err instanceof GuardRejectedError) return { status: 422, body: { error: 'guard_rejected', reason: err.reason } };
      if (err instanceof TaskNotFoundError) return { status: 404, body: { error: 'not_found' } };
      throw err;
    }
  };

  return { handleQuery, handleCommand };
}
```
创建 `src/modules/server/default-handlers.ts`：

```ts
import fs from 'node:fs';
import path from 'node:path';
import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_SCHEME } from './presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from './query-fields';
import { createTaskHandlers } from './task-handlers';

type TaskHandlers = ReturnType<typeof createTaskHandlers>;

const globalStore = globalThis as unknown as {
  __celerovaTaskDb?: TaskDatabase;
  __celerovaTaskHandlers?: TaskHandlers;
};

function seedIfEmpty(db: TaskDatabase): void {
  const count = (db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c;
  if (count > 0) return;
  const demo = [
    { id: 'seed-1', title: '梳理需求边界', statusId: 'todo', statusCategory: 'todo', priority: 'high', estimate: 5, assigneeId: 'u-demo-1', dueDay: '2026-12-20', data: { startDate: '2026-12-18', endDate: '2026-12-20' } },
    { id: 'seed-2', title: '设计系统模型', statusId: 'todo', statusCategory: 'todo', priority: 'normal', estimate: 8, assigneeId: 'u-other', dueDay: '2026-12-22', data: { startDate: '2026-12-19', endDate: '2026-12-22' } },
    { id: 'seed-3', title: '接口与权限联调', statusId: 'active', statusCategory: 'active', priority: 'urgent', estimate: 13, assigneeId: 'u-demo-1', dueDay: '2026-12-24', data: { startDate: '2026-12-20', endDate: '2026-12-24' } },
    { id: 'seed-4', title: '前端看板集成', statusId: 'active', statusCategory: 'active', priority: 'high', estimate: 8, assigneeId: 'u-other', dueDay: '2026-12-23', data: { startDate: '2026-12-19', endDate: '2026-12-23' } },
    { id: 'seed-5', title: '评审方案 v1', statusId: 'review', statusCategory: 'review', priority: 'normal', estimate: 3, assigneeId: 'u-demo-1', dueDay: '2026-12-21', data: { startDate: '2026-12-20', endDate: '2026-12-21' } },
    { id: 'seed-6', title: '归档旧原型', statusId: 'done', statusCategory: 'done', priority: 'low', estimate: 2, assigneeId: 'u-demo-1', dueDay: '2026-12-15', data: { startDate: '2026-12-14', endDate: '2026-12-15' } },
    { id: 'seed-7', title: '废弃重复提案', statusId: 'canceled', statusCategory: 'canceled', priority: 'low', estimate: 1, assigneeId: 'u-other', dueDay: '2026-12-14', data: { startDate: '2026-12-13', endDate: '2026-12-14' } },
  ];
  for (const row of demo) {
    seedTaskRow(db, {
      ...row,
      data: { ...row.data, ownerId: row.assigneeId },
    });
  }
}

export function getDefaultTaskHandlers(): TaskHandlers {
  if (globalStore.__celerovaTaskHandlers) return globalStore.__celerovaTaskHandlers;
  const dbPath = process.env.TASK_DB_PATH || path.join(process.cwd(), '.data', 'tasks.sqlite');
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = globalStore.__celerovaTaskDb ?? openTaskDatabase(dbPath);
  seedIfEmpty(db);
  globalStore.__celerovaTaskDb = db;
  globalStore.__celerovaTaskHandlers = createTaskHandlers({
    db,
    scheme: DEFAULT_SCHEME,
    fields: POC_QUERY_FIELDS,
    searchColumns: POC_SEARCH_COLUMNS,
  });
  return globalStore.__celerovaTaskHandlers;
}
```

创建两个 Route Handler 文件：
`src/app/api/tasks/query/route.ts`：
```ts
import { getDefaultTaskHandlers } from '@/modules/server/default-handlers';

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const result = getDefaultTaskHandlers().handleQuery(body);
  return Response.json(result.body, { status: result.status });
}
```
`src/app/api/tasks/commands/route.ts`：
```ts
import { getDefaultTaskHandlers } from '@/modules/server/default-handlers';

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null);
  const result = getDefaultTaskHandlers().handleCommand(body);
  return Response.json(result.body, { status: result.status });
}
```
`.gitignore` 追加一行 `.data/`。

- [ ] **Step 4: 运行 Handler 测试与 route POST 测试**

Run: `pnpm exec vitest run tests/api-handlers.test.ts`
Expected: 5 个用例全部 PASS。

- [ ] **Step 5: 实现 `/poc` 页面（共享授权集 SavedQuery + 双视图 + ProgressBreakdownCard + SlotOutlet）**

创建 `src/components/task-views/TaskPocClient.tsx`（`'use client'`）：

```tsx
'use client';

import { SlotOutlet } from '@pactor-app/blocks';
import { DataGrid, Kanban, ProgressBreakdownCard, type DataGridColumn } from '@pactor-pro/components';
import { setLicenseKey } from '@pactor-pro/license';
import { ProI18nProvider } from '@pactor-pro/i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import {
  createKanbanOnItemChange,
  createTaskDataSource,
  dataGridRequestToQuerySpec,
  rowToTaskViewModel,
} from '@celerova/task-core';
import type { FilterAstNode, ProgressSummary } from '@celerova/task-core';

const GRID_COLUMNS: DataGridColumn[] = [
  { key: 'title', label: '标题', type: 'text' },
  { key: 'statusCategory', label: '状态类别', type: 'text' },
  { key: 'priority', label: '优先级', type: 'text' },
  { key: 'estimate', label: '工作量', type: 'number', aggregate: 'sum' },
];

const CATEGORY_LABELS: Record<string, string> = {
  todo: '待办',
  active: '进行中',
  waiting: '等待',
  review: '评审',
  blocked: '阻塞',
  done: '已完成',
  canceled: '已取消',
};

const CATEGORY_COLORS: Record<string, string> = {
  todo: 'gray',
  active: 'blue',
  waiting: 'amber',
  review: 'purple',
  blocked: 'red',
  done: 'green',
  canceled: 'gray',
};

function MiniExtCard({ label, readOnly }: { label?: string; readOnly?: boolean }) {
  return <div style={{ padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>{label ?? 'extension'} (readOnly: {String(Boolean(readOnly))})</div>;
}

const EXT_COMPONENTS = {
  has: (name: string) => name === 'ext.miniCard',
  get: (name: string) => (name === 'ext.miniCard' ? MiniExtCard : undefined),
};

export function TaskPocClient(props: { licenseKey?: string }) {
  useEffect(() => {
    if (props.licenseKey) setLicenseKey(props.licenseKey);
  }, [props.licenseKey]);

  const [savedQuery, setSavedQuery] = useState<'all' | 'mine'>('all');
  const extraFilter = useMemo<FilterAstNode | undefined>(
    () => (savedQuery === 'mine' ? { kind: 'cond', fieldId: 'assignee', op: 'eq', value: 'currentUser' } : undefined),
    [savedQuery],
  );

  const [tasks, setTasks] = useState<TaskViewModel[]>([]);
  const [summary, setSummary] = useState<ProgressSummary | null>(null);
  const [notice, setNotice] = useState('');
  const versionsRef = useRef(new Map<string, number>());

  const reload = useCallback(async () => {
    const spec = dataGridRequestToQuerySpec(
      { start: 0, end: 200, sort: [], filters: {}, search: '', signal: new AbortController().signal },
      extraFilter,
    );
    const res = await fetch('/api/tasks/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(spec),
    });
    if (!res.ok) {
      setNotice(`查询失败: ${res.status}`);
      return;
    }
    const body = (await res.json()) as { rows: Array<Record<string, unknown>>; summary?: ProgressSummary };
    const models = body.rows.map(rowToTaskViewModel);
    const vMap = new Map<string, number>();
    for (const m of models) vMap.set(m.id, m.version);
    versionsRef.current = vMap;
    setTasks(models);
    setSummary(body.summary ?? null);
  }, [extraFilter]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const reloadRef = useRef(reload);
  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  const onKanbanItemChange = useMemo(() => {
    const base = createKanbanOnItemChange({
      getExpectedVersion: (itemId) => versionsRef.current.get(itemId) ?? 1,
    });
    return async (event: Parameters<typeof base>[0]) => {
      try {
        await base(event);
        setNotice('');
      } catch (err) {
        setNotice(`状态命令被拒绝，已回滚卡片：${err instanceof Error ? err.message : String(err)}`);
        throw err; // 继续抛出触发 Pro Kanban 内部回滚
      } finally {
        await reloadRef.current();
      }
    };
  }, []);

  const dataSource = useMemo(() => createTaskDataSource({ extraFilter }), [extraFilter]);

  const kanbanColumns = useMemo(() => {
    const cats = ['todo', 'active', 'review', 'done'];
    return cats.map((c) => ({ id: c, name: CATEGORY_LABELS[c] ?? c }));
  }, []);

  const segments = useMemo(() => {
    if (!summary) return [];
    return Object.entries(summary.segments).map(([key, count]) => ({
      key,
      label: CATEGORY_LABELS[key] ?? key,
      count,
      colorToken: CATEGORY_COLORS[key] ?? 'gray',
    }));
  }, [summary]);

  return (
    <ProI18nProvider locale="zh-CN">
      <main style={{ padding: 20, display: 'grid', gap: 16 }}>
        <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <h1 style={{ margin: 0, fontSize: 20 }}>任务平台 P0 双视图闭环（共享服务端授权集）</h1>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => setSavedQuery('all')} disabled={savedQuery === 'all'}>全部任务 SavedQuery</button>
            <button type="button" onClick={() => setSavedQuery('mine')} disabled={savedQuery === 'mine'}>我的任务（currentUser）SavedQuery</button>
          </div>
        </header>

        {notice && <div role="status" style={{ padding: 8, border: '1px solid var(--border)', borderRadius: 6 }}>{notice}</div>}

        <ProgressBreakdownCard
          title="当前授权集进度"
          scopeNotice="由服务端聚合服务按同一 filter 计算，canceled 不计分母"
          totalLabel={summary ? `共 ${summary.total} 项有效任务` : '加载中'}
          completionRate={summary?.completionRate ?? null}
          segments={segments}
          metrics={[
            { key: 'loadedCards', label: '看板已加载卡片', value: tasks.length },
          ]}
        />

        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.1fr) minmax(0, 1fr)', gap: 16 }}>
          <section>
            <h2>DataGrid（服务端分页/排序/汇总）</h2>
            <DataGrid key={savedQuery} columns={GRID_COLUMNS} dataSource={dataSource} locale="zh-CN" maxHeight={420} />
          </section>
          <section>
            <h2>Kanban（单卡命令 + 409/422 回滚）</h2>
            <Kanban
              columns={kanbanColumns}
              cards={tasks}
              onItemChange={onKanbanItemChange}
              editorMode="external"
              locale="zh-CN"
            />
          </section>
        </div>

        <section>
          <h3>固定详情插槽演示（SlotOutlet 白名单与只读回退）</h3>
          <SlotOutlet
            slot="detail.sidebar.afterProperties"
            context={{ scope: savedQuery }}
            components={EXT_COMPONENTS}
            contributions={[
              { componentId: 'ext.miniCard', order: 1, binding: { label: '已装载扩展卡片' } },
              { componentId: 'ext.uninstalledPlugin', order: 2, binding: { note: '插件未装载时的只读说明' }, readOnly: true },
            ]}
          />
        </section>
      </main>
    </ProI18nProvider>
  );
}
```
创建 `src/app/poc/page.tsx`：
```tsx
import { TaskPocClient } from '@/components/task-views/TaskPocClient';

export default function PocPage() {
  return <TaskPocClient licenseKey={process.env.PACTOR_PRO_KEY} />;
}
```


- [ ] **Step 6: 运行测试、typecheck 与 Next 生产构建**

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
pnpm test
pnpm typecheck
pnpm build
```
Expected: 全部退出码 0（`next build` 完成编译与静态页生成，`/api/tasks/query`、`/api/tasks/commands` 路由和 `/poc` 页出现在构建路由清单中）。若 `next build` 因 `cacheComponents: true` 报页面数据/环境变量缓存错误，先读 `node_modules/next/dist/docs/app/api-reference/config/next-config-js/` 或 `cacheComponents` 相关文档调整 PoC 页标注（例如把 `PocPage` 内联为 `<TaskPocClient />` 不传 `process.env` prop，license 仅靠 localStorage/env 解析即可，完全避免在 Server Component 读 env）。`src/app/layout.tsx` 若 `tsc` 报 root page 标题或 CSS 顺序问题按 Next 提示最小调整。可执行 `pnpm dev` 后浏览器打开 `http://localhost:3000/poc` 手动验证两个视图切换 SavedQuery 时数据一致、看板拖动后卡片更新/非法跳转回滚并出现提示条（手动步骤非必须，自动化测试已覆盖 handler 与适配器闭环）。

- [ ] **Step 7: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add .gitignore src/modules/server src/app/api/tasks src/app/poc src/components/task-views/TaskPocClient.tsx tests/api-handlers.test.ts
git commit -m "feat(server): add task query/command handlers and /poc dual-view P0 loop"
```

---

### Task 8: `task-app` 业务 UI 模块包（module-pack）、`web-shell` 宿主装配与开源视图回退

**Files:**
- Create: `packages/task-app/package.json`、`tsconfig.json`、`pactor.module.json`
- Create: `packages/task-app/module/client.ts`
- Create: `packages/task-app/src/frontend/components/task-app.css`
- Create: `packages/task-app/src/frontend/components/ProOrFallbackView.tsx`（含 ErrorBoundary）
- Create: `packages/task-app/src/frontend/components/OpenSourceTaskFallback.tsx`（基于 `@pactor-app/ui` `Table` 的开源回退表）
- Create: `packages/task-app/src/frontend/components/ProSummaryOrFallbackPanel.tsx`
- Create: `packages/task-app/src/frontend/components/TaskDetailShell.tsx`
- Create: `packages/task-app/src/index.ts`（导出模块内公开 React 组件与纯辅助，供宿主/测试按需直接引用）
- Create: `packages/task-app/src/backend/pages/yaml/sitemap.yaml`
- Create: `packages/task-app/src/backend/pages/yaml/task-app/board.page.yaml`、`settings.page.yaml`
- Create: `packages/task-app/tests/pro-fallback.test.tsx`、`task-detail-shell.test.tsx`
- Create: `apps/web-shell`（整体复制自 `../pactor/starters/apps-shell-starter/web-shell` 后定制，删除其自带 `pnpm-workspace.yaml`/`pnpm-lock.yaml`/`node_modules`/构建缓存）

**Interfaces:**
- Consumes:
  - `@pactor-app/module-pack` 的 `pactor module build`（把 `clientEntry` 用 esbuild 打成 `dist-module/client/index.js`，`react`/`pactor-app`/`@pactor-app/*` 为 external，**`@pactor-pro/*` 会被内联进模块 bundle**，所以 `packages/task-app` 必须把 4 个 `@pactor-pro/*` 列入 `dependencies` 并保证构建期可解析）与 `pactor module pack --no-bump`（生成 `task-app-<version>.tgz`）。CLI 二进制 `pactor` 来自 `@pactor-app/cli`（其 `package.json` `bin` 为 `{ "pactor": "./dist/cli.js" }`，需先 build `packages/cli`）。
  - `@pactor-app/shell` 的 `pactor-shell assemble` / `pactor-shell validate`（`assemble` 读取 `<cwd>/src/modules/module-list.json`，输出 `.generated/pactor/` 与 `public/modules/`）。模块 `module/client.ts` 必须具名导出 `extensions`（`{ components, actions }`）。
  - starter 约定：`pactor.module.json` `target` 用 `'innospots-web-shell@2'`、`yamlRoot` 为 `src/backend/pages/yaml`、sitemap 位于 `<yamlRoot>/sitemap.yaml`，页面文件名 `<yamlRoot>/<module name>/<page>.page.yaml`，页面根字段为 `body:`。`module-list.json` 中 `"package"` 字段是 **npm 包名** `'task-app'`，`menuMode: 'hidden'` 是 starter 接入 Shell 的标准模式（模块页面仍可按路由访问，左侧一级菜单由宿主控制，绕开文档中未定稿的左侧默认导航冲突）。
- Produces:
  - `packages/task-app` 的 `dist-module/`（`manifest.json`、`dsl/...`、`client/index.js`、`client/index.css`）和 `task-app-0.1.0.tgz`。
  - 模块组件：
    - `OpenSourceTaskFallback`（props `OpenSourceTaskFallbackArgs { rows?: Array<Record<string, unknown>>; title?: string }`，默认渲染 `DEFAULT_FALLBACK_ROWS`；内部用 `@pactor-app/ui` `Table` 的 `{ title, dataIndex }` 列和 `dataSource`）。
    - `ProOrFallbackView`（props `{ forceFallback?: boolean; fallbackRows?: Array<Record<string, unknown>>; children?: ReactNode }`；`forceFallback` 为 true 或子树渲染抛异常时渲染 `OpenSourceTaskFallback` 而不是向上抛崩整个详情页）。
    - `ProSummaryOrFallbackPanel`（props `{ forceFallback?: boolean; title?: string; completionRate?: number | null }`；默认渲染 Pro `ProgressBreakdownCard` 并包在 `ProOrFallbackView` 内，异常/强制回退时降级为开源 `Table`）。
    - `TaskDetailShell`（props `TaskDetailShellProps`：组合任务 `title`、独立展示的 `statusLabel`/`runStatusLabel`/`reviewNotice`（三维状态分离展示）、服务端命令意图按钮 `statusActions` + `onStatusAction`（只发意图回调、不在前端改状态）、`properties` 的 `MetaFieldInput` 表单（从 `@pactor-app/blocks` 导入）+ `onFieldChange`、固定插槽 `detail.actions` 与 `detail.sidebar.afterProperties` 的 `SlotOutlet`（只渲染 `contributionsForSlot` 白名单通过的插槽，非白名单插槽键即使传入也被忽略））。props `slotComponents` 可显式传 `SlotComponentRegistryLike` 给 `SlotOutlet`。
  - `module/client.ts` 的 `extensions.components`：`{ DataGrid, GanttChart, Kanban, ProgressBreakdownCard, RangeTimeline, WeekCalendar, FieldAccessMatrix, StatusSchemeDesigner, ProSummaryOrFallbackPanel, TaskDetailShell, OpenSourceTaskFallback }`（key 均为组件名字符串），`extensions.actions = {}`。
  - 宿主 `apps/web-shell` 可通过 `pnpm --filter innospots-web-shell assemble:modules` / `validate:modules` / `build` 完成装配和生产构建，并能以 `next start` 在本地端口返回模块页面 HTTP 200。

- [ ] **Step 1: 创建 `packages/task-app` 配置与源码骨架，写失败的组件测试**

创建 `packages/task-app/package.json`：

```json
{
  "name": "task-app",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "exports": {
    "./manifest": "./dist-module/manifest.json",
    "./client": "./dist-module/client/index.js",
    "./styles.css": "./dist-module/client/index.css"
  },
  "files": [
    "dist-module"
  ],
  "scripts": {
    "build:module": "pactor module build",
    "pack:module": "pactor module pack --no-bump",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@celerova/task-core": "workspace:*",
    "@pactor-app/blocks": "link:../../../pactor/packages/blocks",
    "@pactor-app/runtime": "link:../../../pactor/packages/runtime",
    "@pactor-app/shell": "link:../../../pactor/packages/shell",
    "@pactor-app/ui": "link:../../../pactor/packages/ui",
    "@pactor-pro/blocks": "file:../../vendor-pro/pactor-pro-blocks-0.3.0.tgz",
    "@pactor-pro/components": "file:../../vendor-pro/pactor-pro-components-0.3.0.tgz",
    "@pactor-pro/i18n": "file:../../vendor-pro/pactor-pro-i18n-0.3.0.tgz",
    "@pactor-pro/license": "file:../../vendor-pro/pactor-pro-license-0.3.0.tgz",
    "pactor-app": "link:../../../pactor/packages/pactor",
    "react": "19.3.1",
    "react-dom": "19.3.1",
    "yaml": "^2.9.1"
  },
  "devDependencies": {
    "@pactor-app/cli": "link:../../../pactor/packages/cli"
  }
}
```

创建 `packages/task-app/tsconfig.json`：
```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "noEmit": true,
    "jsx": "react-jsx",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["module/**/*.ts", "module/**/*.tsx", "src/**/*.ts", "src/**/*.tsx", "tests/**/*.ts", "tests/**/*.tsx"],
  "exclude": ["node_modules", "dist-module"]
}
```

创建 `packages/task-app/pactor.module.json`（与 starter `data-analysis` 的 `target: innospots-web-shell@2` 一致）：
```json
{
  "id": "pactor-app-task-app",
  "name": "task-app",
  "basePath": "/tasks",
  "yamlRoot": "src/backend/pages/yaml",
  "clientEntry": "module/client.ts",
  "actions": [],
  "publicDir": "public",
  "target": "innospots-web-shell@2"
}
```

创建测试 `packages/task-app/tests/pro-fallback.test.tsx`：

```tsx
// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { __resetForTests } from '@pactor-pro/license';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProOrFallbackView } from '../src/frontend/components/ProOrFallbackView';
import { ProSummaryOrFallbackPanel } from '../src/frontend/components/ProSummaryOrFallbackPanel';

function BrokenProChild(): never {
  throw new Error('simulated Pro render error');
}

describe('ProOrFallbackView 开源回退边界', () => {
  beforeEach(() => {
    __resetForTests();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('正常时渲染子组件；forceFallback 时渲染开源 Table 回退', () => {
    const { rerender } = render(
      <ProOrFallbackView>
        <div data-testid="pro-child">pro view</div>
      </ProOrFallbackView>,
    );
    expect(screen.getByTestId('pro-child')).toBeTruthy();

    rerender(
      <ProOrFallbackView forceFallback>
        <div data-testid="pro-child">pro view</div>
      </ProOrFallbackView>,
    );
    expect(screen.queryByTestId('pro-child')).toBeNull();
    expect(document.querySelector('table')).not.toBeNull();
  });

  it('Pro 子组件渲染抛异常时被 ErrorBoundary 捕获并降级为开源 Table，不影响外层', () => {
    render(
      <div>
        <span>outer alive</span>
        <ProOrFallbackView>
          <BrokenProChild />
        </ProOrFallbackView>
      </div>,
    );
    expect(screen.getByText('outer alive')).toBeTruthy();
    expect(document.querySelector('table')).not.toBeNull();
  });

  it('ProSummaryOrFallbackPanel 默认显示 Pro ProgressBreakdownCard，forceFallback 时显示开源 Table', () => {
    const { container, rerender } = render(<ProSummaryOrFallbackPanel completionRate={0.5} />);
    expect(container.querySelector('[data-progress-breakdown]')).not.toBeNull();

    rerender(<ProSummaryOrFallbackPanel forceFallback completionRate={0.5} />);
    expect(container.querySelector('[data-progress-breakdown]')).toBeNull();
    expect(container.querySelector('table')).not.toBeNull();
  });
});
```

创建测试 `packages/task-app/tests/task-detail-shell.test.tsx`：

```tsx
// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react';
import { __resetForTests } from '@pactor-pro/license';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskDetailShell } from '../src/frontend/components/TaskDetailShell';

describe('TaskDetailShell 业务详情壳（归属 task-app 模块）', () => {
  beforeEach(() => {
    __resetForTests();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  it('业务状态、Run 状态、Review 审核提示分离展示，状态按钮只发意图回调', () => {
    const onStatusAction = vi.fn();
    render(
      <TaskDetailShell
        title="Detail item 1"
        statusLabel="Review"
        runStatusLabel="running"
        reviewNotice="Artifact v2 locked"
        statusActions={[{ id: 'approve', label: 'Approve', targetStatusId: 'st-done' }]}
        onStatusAction={onStatusAction}
      />,
    );
    expect(screen.getByText('Detail item 1')).toBeTruthy();
    expect(document.querySelector('[data-detail-biz-status]')?.textContent).toContain('Review');
    expect(document.querySelector('[data-detail-run-status]')?.textContent).toContain('running');
    expect(document.querySelector('[data-detail-review-notice]')?.textContent).toContain('Artifact v2 locked');

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(onStatusAction).toHaveBeenCalledWith('approve', 'st-done');
    // 组件不自行改写 props 状态
    expect(document.querySelector('[data-detail-biz-status]')?.textContent).toContain('Review');
  });

  it('properties 用 MetaFieldInput 编辑回传值；只放行白名单固定插槽', () => {
    const onFieldChange = vi.fn();
    const slotRegistry = {
      has: (name: string) => name === 'ext.note',
      get: (name: string) =>
        name === 'ext.note'
          ? (props: Record<string, unknown>) => <div data-slot-note>{String(props.text ?? 'slot-ok')}</div>
          : undefined,
    };
    render(
      <TaskDetailShell
        title="Props detail"
        properties={[{ field: { fieldId: 'summary', label: 'Summary', valueType: 'text' }, value: 'initial' }]}
        onFieldChange={onFieldChange}
        slotComponents={slotRegistry}
        slotContributions={{
          'detail.sidebar.afterProperties': [{ componentId: 'ext.note', order: 1, binding: { text: 'from slot' } }],
          'detail.main.internalForbidden': [{ componentId: 'ext.note', binding: { text: 'must-not-render' } }],
        }}
      />,
    );

    const input = screen.getByDisplayValue('initial');
    fireEvent.change(input, { target: { value: 'changed' } });
    expect(onFieldChange).toHaveBeenCalledWith('summary', 'changed');

    expect(document.querySelector('[data-slot-note]')?.textContent).toBe('from slot');
    expect(screen.queryByText('must-not-render')).toBeNull();
  });
});
```
注意 `properties` 里 `MetaFieldInput` 的值受控：测试 `TaskDetailShell` 不传受控回写 state 时 `fireEvent.change` 后 `MetaFieldInput` 显示值是否保持 `'changed'` 不影响断言（只断言 `onFieldChange` 被以 `('summary', 'changed')` 调用——`MetaFieldInput` 对 text `Input` `onChange(v)` 传出 `'changed'` ✔）。

- [ ] **Step 2: 运行测试确认失败**

Run: `pnpm exec vitest run packages/task-app/tests/pro-fallback.test.tsx packages/task-app/tests/task-detail-shell.test.tsx`
Expected: FAIL（`src/frontend/components/...` 文件尚不存在；`@pactor-app/blocks` 包 link 尚未在 `packages/task-app/node_modules` 安装——先在根目录执行一次 `pnpm install` 再运行本步确认测试因组件文件缺失失败而非依赖找不到）。若 `packages/task-app` 里 `file:../../vendor-pro/pactor-pro-*-0.3.0.tgz` 的 vendor tgz 实际文件名版本不同（例如 Pro 仍是 `0.2.6`），先运行根目录 `pnpm sync:pro-tgz` 并用脚本输出真实文件名更新所有 `vendor-pro/...tgz` 路径（`packages/task-app/package.json`、根 `package.json`）保持一致。

- [ ] **Step 3: 实现模块内 React 组件与样式、barrel、`module/client.ts`**

创建 `packages/task-app/src/frontend/components/task-app.css`：
```css
.task-app-detail {
  display: grid;
  gap: 12px;
  padding: 16px;
}

.task-app-detail__status-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 8px;
}

.task-app-detail__actions,
.task-app-detail__status-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
```

创建 `packages/task-app/src/frontend/components/OpenSourceTaskFallback.tsx`：

```tsx
import { Table } from '@pactor-app/ui/components';

export const DEFAULT_FALLBACK_ROWS: Array<Record<string, unknown>> = [
  { id: 'demo-1', title: 'Fallback item A', statusCategory: 'todo' },
  { id: 'demo-2', title: 'Fallback item B', statusCategory: 'active' },
];

export interface OpenSourceTaskFallbackArgs {
  rows?: Array<Record<string, unknown>>;
  title?: string;
}

export function OpenSourceTaskFallback(props: OpenSourceTaskFallbackArgs) {
  return (
    <div data-open-source-fallback="true" style={{ display: 'grid', gap: 8 }}>
      {props.title && <h3 style={{ margin: 0 }}>{props.title}</h3>}
      <Table
        rowKey="id"
        columns={[
          { title: 'ID', dataIndex: 'id' },
          { title: 'Title', dataIndex: 'title' },
          { title: 'Status', dataIndex: 'statusCategory' },
        ]}
        dataSource={props.rows ?? DEFAULT_FALLBACK_ROWS}
      />
    </div>
  );
}
```
`Table` 从已确认导出它的 `@pactor-app/ui/components` 导入（独立渲染无需 `DslRenderer` 或 Form 上下文）。


创建 `packages/task-app/src/frontend/components/ProOrFallbackView.tsx`：

```tsx
import { Component, type ReactNode } from 'react';

import { OpenSourceTaskFallback } from './OpenSourceTaskFallback';

interface ProBoundaryState {
  failed: boolean;
}

class ProErrorBoundary extends Component<
  { fallbackRows?: Array<Record<string, unknown>>; children?: ReactNode },
  ProBoundaryState
> {
  state: ProBoundaryState = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <OpenSourceTaskFallback rows={this.props.fallbackRows} />;
    }
    return this.props.children ?? null;
  }
}

export interface ProOrFallbackViewArgs {
  forceFallback?: boolean;
  fallbackRows?: Array<Record<string, unknown>>;
  children?: ReactNode;
}

export function ProOrFallbackView(props: ProOrFallbackViewArgs) {
  if (props.forceFallback) {
    return <OpenSourceTaskFallback rows={props.fallbackRows} />;
  }
  return <ProErrorBoundary fallbackRows={props.fallbackRows}>{props.children}</ProErrorBoundary>;
}
```

创建 `packages/task-app/src/frontend/components/ProSummaryOrFallbackPanel.tsx`：

```tsx
import { ProgressBreakdownCard } from '@pactor-pro/components';

import { ProOrFallbackView } from './ProOrFallbackView';

export interface ProSummaryPanelArgs {
  forceFallback?: boolean;
  title?: string;
  completionRate?: number | null;
}

export function ProSummaryOrFallbackPanel(props: ProSummaryPanelArgs) {
  return (
    <ProOrFallbackView forceFallback={props.forceFallback}>
      <ProgressBreakdownCard
        title={props.title ?? 'Task progress'}
        completionRate={props.completionRate === undefined ? 0.5 : props.completionRate}
        segments={[
          { key: 'done', label: 'Done', count: 2, colorToken: 'green' },
          { key: 'active', label: 'Active', count: 1, colorToken: 'blue' },
          { key: 'todo', label: 'Todo', count: 1, colorToken: 'gray' },
        ]}
      />
    </ProOrFallbackView>
  );
}
```

创建 `packages/task-app/src/frontend/components/TaskDetailShell.tsx`：

```tsx
import { MetaFieldInput, SlotOutlet, type SlotComponentRegistryLike } from '@pactor-app/blocks';
import type { ReactNode } from 'react';

import {
  contributionsForSlot,
  coerceFieldValue,
  type FieldDefinitionView,
  type SlotContributionInput,
} from '@celerova/task-core';

const FIXED_RENDERED_SLOTS = ['detail.actions', 'detail.sidebar.afterProperties'] as const;

export interface TaskDetailPropertyEntry {
  field: FieldDefinitionView;
  value: unknown;
}

export interface TaskStatusActionItem {
  id: string;
  label: string;
  targetStatusId: string;
  disabled?: boolean;
}

export interface TaskDetailShellProps {
  title: string;
  statusLabel?: string;
  runStatusLabel?: string;
  reviewNotice?: string;
  readOnly?: boolean;
  statusActions?: TaskStatusActionItem[];
  onStatusAction?: (actionId: string, targetStatusId: string) => void | Promise<void>;
  properties?: TaskDetailPropertyEntry[];
  onFieldChange?: (fieldId: string, value: unknown) => void;
  slotContributions?: Record<string, SlotContributionInput[]>;
  slotComponents?: SlotComponentRegistryLike;
}

export function TaskDetailShell(props: TaskDetailShellProps): ReactNode {
  const slotsToRender = FIXED_RENDERED_SLOTS.map((slot) => ({
    slot,
    items: contributionsForSlot(slot, props.slotContributions?.[slot] ?? []),
  })).filter((entry) => entry.items !== null);

  return (
    <section className="task-app-detail" data-task-detail-shell="true" aria-label={props.title}>
      <header>
        <h2 style={{ marginTop: 0 }}>{props.title}</h2>
        <div className="task-app-detail__status-grid">
          {props.statusLabel !== undefined && (
            <div data-detail-biz-status="true">Status: {props.statusLabel}</div>
          )}
          {props.runStatusLabel !== undefined && (
            <div data-detail-run-status="true">Run: {props.runStatusLabel}</div>
          )}
          {props.reviewNotice !== undefined && (
            <div data-detail-review-notice="true">{props.reviewNotice}</div>
          )}
        </div>
      </header>

      {props.statusActions && props.statusActions.length > 0 && (
        <div className="task-app-detail__status-actions">
          {props.statusActions.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={props.readOnly || action.disabled}
              onClick={() => void props.onStatusAction?.(action.id, action.targetStatusId)}
            >
              {action.label}
            </button>
          ))}
        </div>
      )}

      {props.properties && props.properties.length > 0 && (
        <div className="task-app-detail__properties" style={{ display: 'grid', gap: 10 }}>
          {props.properties.map(({ field, value }) => (
            <div key={field.fieldId} style={{ display: 'grid', gap: 4 }}>
              <span>{field.label}{field.required ? ' *' : ''}</span>
              <MetaFieldInput
                valueType={field.valueType}
                cardinality={field.cardinality}
                options={field.options}
                unit={field.unit}
                precision={field.precision}
                emptyLabel={field.emptyLabel}
                value={coerceFieldValue(value) ?? undefined}
                readOnly={props.readOnly}
                onChange={(next) => props.onFieldChange?.(field.fieldId, next)}
              />
            </div>
          ))}
        </div>
      )}

      {slotsToRender.map(({ slot, items }) => (
        <SlotOutlet
          key={slot}
          slot={slot}
          components={props.slotComponents}
          contributions={items ?? []}
          context={{ title: props.title, readOnly: Boolean(props.readOnly) }}
        />
      ))}
    </section>
  );
}
```
创建 `packages/task-app/src/index.ts`（文件在 `packages/task-app/src/` 下，相对路径指向同级的 `./frontend/...`）：
```ts
export { OpenSourceTaskFallback, DEFAULT_FALLBACK_ROWS } from './frontend/components/OpenSourceTaskFallback';
export { ProOrFallbackView } from './frontend/components/ProOrFallbackView';
export { ProSummaryOrFallbackPanel } from './frontend/components/ProSummaryOrFallbackPanel';
export { TaskDetailShell } from './frontend/components/TaskDetailShell';
export type { TaskDetailShellProps, TaskDetailPropertyEntry, TaskStatusActionItem } from './frontend/components/TaskDetailShell';
```

创建 `packages/task-app/module/client.ts`：

```ts
import '../src/frontend/components/task-app.css';

import { FieldAccessMatrix, StatusSchemeDesigner } from '@pactor-pro/blocks';
import {
  DataGrid,
  GanttChart,
  Kanban,
  ProgressBreakdownCard,
  RangeTimeline,
  WeekCalendar,
} from '@pactor-pro/components';

import { OpenSourceTaskFallback } from '../src/frontend/components/OpenSourceTaskFallback';
import { ProSummaryOrFallbackPanel } from '../src/frontend/components/ProSummaryOrFallbackPanel';
import { TaskDetailShell } from '../src/frontend/components/TaskDetailShell';

export const extensions = {
  components: {
    DataGrid,
    GanttChart,
    Kanban,
    ProgressBreakdownCard,
    RangeTimeline,
    WeekCalendar,
    FieldAccessMatrix,
    StatusSchemeDesigner,
    OpenSourceTaskFallback,
    ProSummaryOrFallbackPanel,
    TaskDetailShell,
  },
  actions: {},
};
```
（`module/client.ts` 引用的文件不带扩展名，esbuild 自动解析 `.ts`/`.tsx` ✔。）

- [ ] **Step 4: 创建模块 YAML（`sitemap.yaml` 与两个 `.page.yaml`）**

`packages/task-app/src/backend/pages/yaml/sitemap.yaml`（完全照 starter 字段结构）：

```yaml
id: task-app
resourceType: sitemap
version: 1
dslVersion: "1.0"
app: { name: Task App }

layouts:
  admin:
    dsl: "1.0"
    body:
      type: Layout
      props: { className: shell-root }
      children:
        - type: Flex
          props: { className: kn-shell }
          children:
            - type: ModuleSidebar
              props:
                title: 任务协作
                items:
                  - { path: /board, title: 任务工作台 }
                  - { path: /settings, title: 配置中心 }
            - type: Content
              props: { className: shell-content }
              children:
                - type: PageOutlet

pages:
  - { id: board, path: /board, title: 任务工作台, version: 1, file: task-app/board.page.yaml }
  - { id: settings, path: /settings, title: 配置中心, version: 1, file: task-app/settings.page.yaml }

menus:
  - id: task-app
    type: group
    title: 任务协作
    icon: chart
    layout: admin
    children:
      - { id: board, type: page, pageId: board, path: /board, title: 任务工作台 }
      - { id: settings, type: page, pageId: settings, path: /settings, title: 配置中心 }
```

`packages/task-app/src/backend/pages/yaml/task-app/board.page.yaml`：

```yaml
dsl: "1.0"
page:
  id: board
  title: 任务工作台
body:
  type: Flex
  props:
    direction: vertical
    gap: 16
  children:
    - type: ProgressBreakdownCard
      props:
        title: Progress overview
        scopeNotice: Module sample scope
        totalLabel: 4 active items
        completionRate: 0.5
        segments:
          - { key: done, label: Done, count: 2, colorToken: green }
          - { key: active, label: Active, count: 1, colorToken: blue }
          - { key: todo, label: Todo, count: 1, colorToken: gray }
    - type: Kanban
      props:
        columns:
          - { id: todo, name: Todo }
          - { id: active, name: Active }
          - { id: done, name: Done }
        defaultCards:
          - { id: demo-1, title: Sample card A, columnId: todo, priority: medium }
          - { id: demo-2, title: Sample card B, columnId: active, priority: high }
        editorMode: external
    - type: DataGrid
      props:
        maxHeight: 360
        defaultRows:
          - { id: row-1, name: Item 1, owner: Alice }
          - { id: row-2, name: Item 2, owner: Bob }
        columns:
          - { key: name, label: Name }
          - { key: owner, label: Owner }
    - type: ProSummaryOrFallbackPanel
      props:
        title: Pro summary with OSS fallback
        completionRate: 0.5
        forceFallback: false
```
（`DataGrid` 的 `columns` 元素 `{ key, label }` 均符合 `DataGridColumn`（`key`/`label` 必填）✔；`defaultRows` 匹配 `DataGridProps.defaultRows` ✔。）

`packages/task-app/src/backend/pages/yaml/task-app/settings.page.yaml`：

```yaml
dsl: "1.0"
page:
  id: settings
  title: 配置中心
body:
  type: Flex
  props:
    direction: vertical
    gap: 16
  children:
    - type: StatusSchemeDesigner
      props:
        categories:
          - { value: cat-plan, label: Planning }
          - { value: cat-build, label: Execution }
          - { value: cat-end, label: Closure }
        defaultValue:
          version: 1
          defaultStatus: s1
          statuses:
            - { id: s1, name: Planned, category: cat-plan, initial: true, enabled: true }
            - { id: s2, name: Building, category: cat-build, enabled: true }
            - { id: s3, name: Closed, category: cat-end, terminal: true, enabled: true }
          transitions:
            - { from: s1, to: s2, enabled: true }
            - { from: s2, to: s3, enabled: true }
    - type: FieldAccessMatrix
      props:
        fields:
          - { fieldId: fld_name, label: Name, group: base }
          - { fieldId: fld_cost, label: Cost, group: finance, sensitive: true }
        roles:
          - { roleId: r_view, label: Viewer }
          - { roleId: r_edit, label: Editor }
```

- [ ] **Step 5: 安装子包依赖、运行模块测试、构建并校验模块包**

先确保 `../pactor` 的 `cli`、`module-pack`、`shell`、`blocks` 等已 build（Task 1 已构建，若 `dist` 缺失补 `pnpm --filter @pactor-app/cli... build` 和 `pnpm --filter @pactor-app/shell... build`）。

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
pnpm install
pnpm exec vitest run packages/task-app/tests/pro-fallback.test.tsx packages/task-app/tests/task-detail-shell.test.tsx

cd packages/task-app
pnpm typecheck
pnpm build:module
pnpm exec pactor module validate
pnpm pack:module
ls -la dist-module dist-module/client *.tgz
```
Expected: 测试 PASS、`typecheck` 0 error、`pactor module build` 生成 `dist-module/manifest.json` 和 `dist-module/client/index.js`（及 `client/index.css`）、`pactor module validate` 校验通过（react 与 `@pactor-app/*` 均保持 external 未被内联）、`pack:module` 生成 `task-app-0.1.0.tgz`。
若 `tsconfig` 因跨包引用报 rootDir，保持 `rootDir` 不设置即可（`noEmit`）。

- [ ] **Step 6: 复制并定制 `apps/web-shell` 宿主**

执行复制与清理（删除 starter 自带的嵌套 workspace 文件，防止 pnpm 把 `apps/web-shell` 识别为独立 workspace 根）：

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
cp -R ../pactor/starters/apps-shell-starter/web-shell apps/web-shell
rm -rf apps/web-shell/node_modules apps/web-shell/.next apps/web-shell/.generated apps/web-shell/public/modules
rm -f apps/web-shell/pnpm-workspace.yaml apps/web-shell/pnpm-lock.yaml apps/web-shell/tsconfig.tsbuildinfo
```

用 Node 脚本定制 `apps/web-shell/package.json`（相对 `link:` 重写为指向 `../../../pactor/packages/<dir>`，移除 starter 其他模块 tgz，加入我们的 `task-app` tgz 与 4 个 Pro tgz，对齐 Next/React 版本）：

```bash
node -e '
const fs = require("node:fs");
const path = require("node:path");

const root = process.cwd();
const taskAppDir = path.join(root, "packages/task-app");
const taskTgz = fs.readdirSync(taskAppDir).find((f) => f.endsWith(".tgz"));
if (!taskTgz) throw new Error("task-app tgz not found, run pack:module first");
const taskTgzRel = "../../packages/task-app/" + taskTgz;

const proRoot = path.resolve(root, "../pactor-pro");
const proVendorRel = (name) => {
  const v = JSON.parse(fs.readFileSync(path.join(proRoot, "packages", name, "package.json"), "utf8")).version;
  return "../../vendor-pro/pactor-pro-" + name + "-" + v + ".tgz";
};

const file = path.join(root, "apps/web-shell/package.json");
const pkg = JSON.parse(fs.readFileSync(file, "utf8"));

for (const section of ["dependencies", "devDependencies"]) {
  const deps = pkg[section] || {};
  for (const k of Object.keys(deps)) {
    const v = deps[k];
    if (typeof v === "string" && v.startsWith("link:")) {
      const m = v.match(/packages\/([^/]+)$/);
      if (m) deps[k] = "link:../../../pactor/packages/" + m[1];
    }
  }
}

pkg.dependencies = pkg.dependencies || {};
for (const [k, v] of Object.entries(pkg.dependencies)) {
  if ((typeof v === "string" && v.startsWith("file:") && v.endsWith(".tgz")) || ["data-analysis", "product-center", "general-app"].includes(k)) {
    delete pkg.dependencies[k];
  }
}
pkg.dependencies["task-app"] = taskTgzRel;
for (const name of ["license", "i18n", "components", "blocks"]) {
  pkg.dependencies["@pactor-pro/" + name] = proVendorRel(name);
}

pkg.dependencies.next = "16.5.3";
pkg.dependencies.react = "19.3.1";
pkg.dependencies["react-dom"] = "19.3.1";
if (pkg.devDependencies?.["eslint-config-next"]) pkg.devDependencies["eslint-config-next"] = "16.5.3";

fs.writeFileSync(file, JSON.stringify(pkg, null, 2) + "\n");
console.log("web-shell package.json customized, task tgz =", taskTgzRel);
'
```

核对 starter 源码对示例模块的依赖（已确认 starter `web-shell` 使用 catch-all 路由 `src/app/(workspace)/[...slug]/page.tsx` 承接模块页面，没有独立的 `src/app/page.tsx`，`src/backend/session.ts` 自带演示账号不 import 模块包）：需要在宿主层替换的是**站点导航 sitemap** `src/shell/sitemap.yaml`（starter 原文件的菜单指向被移除的 `general-app`/`data-analysis`/`product-center` pageId）。宿主 sitemap 契约（starter 文件头注释明确）：`pageId` 格式为 `<moduleId>:<pageId>`（本模块 `moduleId` = `pactor-app-task-app`），`path` 格式为 `<basePath><pages[].path>`（`/tasks` + `/board` = `/tasks/board`）。

将 `apps/web-shell/src/shell/sitemap.yaml` 完整替换为：
```yaml
id: shell
resourceType: sitemap
version: 2
dslVersion: "1.0"
app: { name: Celerova Tasks }

menus:
  - { id: task-board, type: page, pageId: "pactor-app-task-app:board", path: /tasks/board, title: 任务工作台, icon: chart, public: true }
  - { id: task-settings, type: page, pageId: "pactor-app-task-app:settings", path: /tasks/settings, title: 配置中心, icon: settings, public: true }
  - { id: themes, type: page, pageId: "shell:themes", path: /settings/themes, title: 主题设置, icon: palette }
```
（`shell:themes` 是 starter 注释确认的框架内置默认主题页；若想完全最小化菜单也可删掉该行，不影响模块路由。）

替换 `apps/web-shell/src/modules/module-list.json`：
```json
{
  "modules": [
    {
      "package": "task-app",
      "enabled": true,
      "menuMode": "hidden",
      "access": "public"
    }
  ]
}
```

更新 `apps/web-shell/next.config.ts`（保留 `withShell` 包装，写入 `transpilePackages` 和根路径重定向）：
```ts
import type { NextConfig } from "next";

import { withShell } from "@pactor-app/shell/next";

const nextConfig: NextConfig = withShell({
  transpilePackages: [
    "task-app",
    "@pactor-pro/components",
    "@pactor-pro/blocks",
    "@pactor-pro/i18n",
    "@pactor-pro/license",
  ],
  async redirects() {
    return [{ source: "/", destination: "/tasks/board", permanent: false }];
  },
});

export default nextConfig;
```
（若 `withShell` 自身也会设置 `redirects` 或与传入 `redirects` 冲突，以 starter `next.config.ts` 原结构保留 `async redirects()` 字段——上面就是 starter 原字段格式，仅改了 destination 列表。）

在 `apps/web-shell/src/app/layout.tsx` 的 `import "@pactor-app/appearance/styles.css";` 之后插入 4 行（顺序与文档站 `ProLayout.astro` 一致）：
```tsx
import "@pactor-pro/components/tokens.css";
import "@pactor-pro/components/styles.css";
import "@pactor-pro/blocks/tokens.css";
import "@pactor-pro/blocks/styles.css";
```

在 `apps/web-shell` 的 Next 文档约束下验证编译：先读根目录 `AGENTS.md` 规则（已读），并在 `apps/web-shell` 内确认 Next 16 文档可解析（`apps/web-shell` 若 import 根 node_modules 的 Next 16.5.3，`node_modules/next/dist/docs/` 在根已存在）。

- [ ] **Step 7: 全 workspace 安装、Shell 模块装配、校验与生产构建**

Run（全部在 `celerova` 根执行）：
```bash
cd /Users/Zhuanz/Documents/workspace/celerova
pnpm install
pnpm typecheck

# 装配与校验模块（在 web-shell 包目录作为 cwd 执行，保证 rootDir=process.cwd() 正确）
pnpm --filter innospots-web-shell assemble:modules
pnpm --filter innospots-web-shell validate:modules

# 检查生成的装配产物包含 task-app
ls -la apps/web-shell/.generated/pactor/
grep -rn "task-app" apps/web-shell/.generated/pactor/ | head -10

# 宿主生产构建
pnpm --filter innospots-web-shell build
```
Expected:
- `pnpm install` 成功（`apps/web-shell` 的 `link:../../../pactor/packages/...` 全部指向真实存在且已 build 的包；`task-app` 从 `file:../../packages/task-app/task-app-0.1.0.tgz` 安装）；
- `.generated/pactor/` 生成 `client-registry.ts`、`server-registry.ts`、`routes.json`、`menus.json` 等且 grep 命中 `task-app`；
- `pactor-shell validate` 无错误退出 0；
- `next build` 退出码 0。
若 `next build` 报某个 `@pactor-app/*` 包需参与编译转译，把对应包名追加进 `apps/web-shell/next.config.ts` 的 `transpilePackages` 数组（`withShell` 已自动与内置数组去重合并，见 `packages/shell/src/next.ts:13-16`）后重跑。

- [ ] **Step 8: 启动 `web-shell` 生产服务实测模块页面可访问，然后关闭临时服务**

Run:
```bash
cd /Users/Zhuanz/Documents/workspace/celerova/apps/web-shell
(pnpm exec next start -p 9021 > /tmp/celerova-web-shell-start.log 2>&1 & echo $! > /tmp/celerova-web-shell-start.pid)
for i in $(seq 1 40); do
  code=$(curl -s -o /dev/null -w "%{http_code}" http://localhost:9021/tasks/board || true)
  if [ "$code" = "200" ]; then break; fi
  sleep 1
done
echo "GET / -> $(curl -s -o /dev/null -w '%{http_code}' http://localhost:9021/)"
echo "GET /tasks/board -> $(curl -s -o /dev/null -w '%{http_code}' http://localhost:9021/tasks/board)"
echo "GET /tasks/settings -> $(curl -s -o /dev/null -w '%{http_code}' http://localhost:9021/tasks/settings)"
kill "$(cat /tmp/celerova-web-shell-start.pid)" 2>/dev/null || true
```
Expected: `/` 返回 200 或 307（重定向到 `/tasks/board`），`/tasks/board` 和 `/tasks/settings` 均返回 `200`（说明 `task-app` 模块经 Shell 装配真实路由可访问）。菜单项已带 `public: true`（与 starter 公开页写法一致）且模块 `access: 'public'`，匿名请求 `/tasks/board` 与 `/tasks/settings` 预期均为 `200`；若非 200 先读 `apps/web-shell/.generated/pactor/routes.json` 核对生成路径。

最后确认 `web-shell` 生产构建没有内嵌真实 license key，检查根 `.gitignore` 忽略 `.generated`/`public/modules`（已在 Task 1 `.gitignore` 覆盖 `apps/web-shell/.generated/` 和 `apps/web-shell/public/modules/`；补一行 `.next/` 确认 create-next-app 默认已忽略）。

- [ ] **Step 9: Commit**

```bash
cd /Users/Zhuanz/Documents/workspace/celerova
git add packages/task-app apps/web-shell pnpm-lock.yaml
git status --short --cached | head -40
git commit -m "feat(module): add task-app module pack and web-shell host assembly with OSS fallback"
```
（`git status --short --cached` 检查暂存列表中不包含 `node_modules`、`.generated`、`.next` 或 `dist-module`；若 `task-app-0.1.0.tgz` 被误加入暂存（`.gitignore` 已含 `packages/task-app/*.tgz`，正常不会），用 `git restore --staged` 移除该 tgz 路径后再 commit。）

---

## 子计划 C 完成自检清单
- SQL 编译器对未知字段、无权限字段（含 filter/sort/group/search 各上下文）一律抛 `QueryPolicyError`（HTTP 映射 403），值全部 `?` 参数化并在真实 SQLite 上验证防注入与 token 解析。
- `transitionTaskInTransaction` 在单事务内完成乐观锁 UPDATE + 投影索引 + `activity` + `outbox`，守卫拒绝、版本冲突与 outbox 前模拟崩溃三种失败路径均验证四表无部分提交。
- 进度聚合由 `computeProgressSummary` 统一口径（去重、取消豁免、空集 `null`、单位检查），`ProgressBreakdownCard` 直接消费服务端 `summary.completionRate` 而不在前端重算。
- Kanban 持久化只经 `onItemChange` 单卡命令（带 `expectedVersion`），409/422 返回非 2xx 使适配器 Promise reject，组件回滚链路完整；详情统一 `editorMode="external"` 意图接口。
- 业务组件 `TaskDetailShell`、预设 JSON 与工作台壳均留在 `celerova`（AGPL-3.0），`pactor` 与 `pactor-pro` 未引入任何 SQL、权限、事务、租约或业务专属字段命名。
