# Celerova Engineering Rules

This file is the entry point for coding agents. Celerova is a human + AI Agent task-management product. The repository currently implements a complete interactive product prototype with in-memory Mock data and a real plugin-extension mechanism.

## Current Phase and Non-Negotiables

- Deliver a complete, page-by-page product prototype. Preserve all visible page structures, routes, dialogs, drawers, tabs, views, Chinese copy, density, responsive behavior, and major interactions.
- All product data must be Mock data. Browser pages request real `/api/v1/**` paths; the current provider is `@celerova/prototype-api` (or an extension's own prototype server), backed by deterministic fixtures and an in-process Store.
- Do not create real business database tables, ORM entities, migrations, seed importers, production auth stores, or real external integrations.
- Writes update the shared in-process Store so subsequent reads and page refreshes see the change inside the same server process. A restart resets to the deterministic seed.
- Do not restore Next.js, `apps/web-shell`, `packages/task-app`, `packages/task-core`, the legacy root `src/`, `presets/`, or legacy SQLite business code.
- The target directory skeleton is required and must exist:
  - `plugins/README.md`
  - `packages/core/**` — README and `.gitkeep` placeholders only
  - `packages/console/src/server/**` — README and `.gitkeep` placeholders only
  - `packages/console/resources/i18n/.gitkeep`
  - `packages/contracts/test/.gitkeep`
- In the prototype phase, `packages/core` and `packages/console/src/server` are structure placeholders only:
  - They must not contain `.ts`, `.tsx`, `.js`, `.mjs`, or `.cjs` files.
  - `packages/core` must not contain `package.json` or `extension.yaml`; it is not a workspace package or runtime extension.
  - `packages/console/src/server` must not be imported, bundled, or registered by the host.
  - Formal backend activation is a future phase; see `docs/task-factor-refactoring-design.md` sections 5.6 and 5.9.

## Development Frameworks

### Whole Repository

- pnpm workspace, Node.js `>=22.11 <25`, ESM, TypeScript strict.
- `apps/portal` is the only Portal shell and composition root.
- Comlino provides the application host, extension lifecycle, HTTP host, resource/permission checks, and UI-module assembly.
- Pactor provides the frontend module protocol, sitemap/runtime/page routing, and page slot contributions.
- Feature extensions are independent plugin projects, never base product packages under `packages/`.

### Frontend Framework and Rules

- React 19 + Vite 8 + Pactor App/Runtime 1.82 + Pactor Pro 0.3 + Comlino Web UI Modules + TanStack Query 5.
- Native React is the main line for complex interactive pages: `packages/console/src/clients/<feature>/`.
- Pactor page routing and page-level access declarations live in `packages/console/src/pages/sitemap.yaml` and the minimal `.page.yaml` entry for each routed page.
- YAML/DSL pages are optional and are not a mandatory starting point. Use a fuller DSL page only when it genuinely helps delivery; React pages keep only the minimal Pactor entry needed for routing and authorization.
- Complex pages, drawers, dialogs, tabs, and page-local views stay in the same feature client. Do not split page-internal tabs into unrelated routes.
- Every browser data request goes through:
  `page/component → feature API → @celerova/contracts descriptor → host HttpAdapter → /api/v1/**`.
- `apps/portal/src/web/host/http-adapter.ts` is the only browser file allowed to call `fetch()`.
- Never add `isMock`, data-source switches, fixture imports, hard-coded business arrays, or direct `/api/**` URLs to React components.
- Server state uses TanStack Query with page-level query/refetch/loading/error handling. UI state stays local; shareable filters/views belong in the URL.
- Visual tokens are owned by `apps/portal/src/web/styles/tokens.css`. Feature and shared styles live under `packages/console/src/clients/shared/styles/*.css`; new isolated components may use CSS Modules. Do not introduce a second theme or palette system.
- Icons use `lucide-react` via the shared icon surface; do not mix icon libraries.

### Backend Framework and Rules

- Backend framework: Comlino 0.5.2 + Cordis 4 RC + `ApiRegistry` + the shared Fastify host.
- `@celerova/contracts` is the pure contract package for base-product HTTP operations: method, path, operationId, TypeBox/JSON Schema, TypeScript types, access policy, data scope, resources, and errors. It must stay framework-free and must not import React, Pactor, Comlino, Cordis, Node, or implementation code.
- Contracts are descriptor values and schemas, not base classes. Implementations provide handlers that reference the contract; `prototype-api` and future formal handlers may share a generic `bindContract(contract, handler)` helper. Never model prototype/formal implementations as subclasses of a contract.
- `packages/prototype-api` is the current base-product endpoint provider:
  - Cordis component + resource declarations + 97 Mock endpoints for 97 base contracts.
  - One endpoint per file: `src/<feature>/endpoint/<action>-<feature>.endpoint.ts`, exactly one `bindContract(...)` call per file.
  - `register-<feature>-endpoints.ts` only imports and aggregates registrations; it must not bind contracts directly.
  - Feature state lives in `src/<feature>/mock/<entity>.store.ts`; deterministic seed slices live in `mock/<entity>.fixture.ts` and derive from `src/shared/mock/seed.generated.ts`.
  - `prototype-api` must not contain UI, Pactor, React, `core`, database, or domain-service layers.
- Extension endpoints belong to their own extension under `src/contracts` and `src/server`; do not add them to base `prototype-api`.
- Formal backend phase (not implemented yet):
  - `packages/console/src/server` implements the same `@celerova/contracts` through formal endpoint handlers and maps responses to VOs.
  - `packages/core` owns domain rules, services, repositories, transactions, and migrations.
  - `prototype-api` and formal base providers must never be loaded at the same time. After the formal provider takes over, remove `prototype-api` entirely.
- No business persistence now. `.data/comlino/control.db` is only the Comlino framework control-plane store (sessions, roles, extension lock). If `better-sqlite3` appears in `pnpm-lock.yaml`, it is a transitive control-plane dependency, not Celerova business storage.

### Extension and Plugin Rules

- A feature extension is a complete, independently versioned unit with `extension.yaml`, `package.json`, and only the capability directories it uses:
  - backend: `src/contracts` (public API contracts) and/or `src/server`
  - frontend: `pactor.module.json`, `src/pages/sitemap.yaml`, optional `src/clients`, optional DSL pages
- Local plugin source projects go in `plugins/<name>/` (or an external repository), never in `packages/`.
- Installed extension artifacts go in `extensions/` and are managed by Comlino. Runtime loading is driven by `config/extensions.portal.yaml`, `config/extensions.portal.lock.yaml`, and installed artifacts; never load `plugins/` source paths at runtime.
- Lifecycle: `validate → pack → install → enable → plan → apply`. Frontend extension artifacts must use self-contained path mode with `frontend.modules[].path: ./dist/frontend`.
- An extension can contribute backend services/endpoints, contracts, React components/pages, DSL pages, resources, and messages without editing Portal, `console`, or `core`.
- Extensions must not import base implementation internals or another extension's internals. Shared public types travel through the extension's exported contracts or public `@celerova/contracts`.
- Public page slots follow `celerova.slot.<area>.<owner>`.
- `pactor.module.json` value `target: "innospots-web-shell@3"` is a Pactor Module protocol identifier, not the removed `apps/web-shell`.
- Full guide and reference implementation:
  - `docs/extension-authoring.md`
  - `tests/fixtures/plugin-probe/`
  - `tests/extensions/plugin-lifecycle.test.ts`

## Repository Layout

```text
apps/portal/                         Portal shell, Comlino composition root, Pactor/Vite host
packages/contracts/                  Base product HTTP contracts (framework-free)
packages/console/                    Base product React clients, Pactor pages, styles
packages/console/src/server/         Formal backend placeholder (README/.gitkeep only)
packages/core/                       Formal core placeholder (README/.gitkeep only)
packages/prototype-api/              Mock base endpoints, stores, fixtures, resources
plugins/README.md                    Local independent plugin source root
extensions/                          Comlino-installed extension artifacts (ignored)
config/                              Extension deployment config and generated lock
tests/fixtures/plugin-probe/         Full-stack extension lifecycle test fixture
tests/architecture/                  Directory and dependency boundary tests
tests/contracts/                     Contract catalog tests
tests/e2e/                           Playwright browser automation
tests/visual/                        Playwright visual snapshots
tests/unit/                          Pure unit tests
```

## Where to Query Docs and Tests

Authority order:

1. `docs/task-factor-refactoring-design.md` — target architecture, dependency graph, module boundaries, directory standards, runtime flow, and plugin lifecycle.
2. `docs/extension-authoring.md` — how to create, build, install, enable, disable, upgrade, and uninstall plugins.
3. `docs/superpowers/plans/2027-01-01-task-factor-refactoring.md` — completed implementation plan and verification record.
4. `README.md` — developer quick start, page routes, commands, and test index.
5. `DESIGN.md` / `PRODUCT.md` — visual design language and product context.
6. `changelog/` — version-and-time-stamped change records for the current repository baseline.

Test locations:

- Architecture/boundary: `tests/architecture/`
- Contracts: `tests/contracts/`
- Mock backend/Store/contracts: `packages/prototype-api/test/` and `tests/unit/`
- Console/Pactor client: `packages/console/test/` and `apps/portal/test/`
- Extension lifecycle: `tests/extensions/` and `tests/fixtures/plugin-probe/`
- Browser automation: `tests/e2e/`
- Visual regression: `tests/visual/`

## Changelog Rules

Every substantial code, configuration, architecture, or documentation change must add a new changelog record under the repository root `changelog/` directory before the task is marked complete.

### Naming and Time

- File name format: `v<version>-<YYYYMMDD>.md`, for example `changelog/v0.1.0-20270102.md`.
- `<version>` must be the root `package.json` `version` at the time the record is written. If a change bumps the version, keep root and workspace package versions aligned and use the new version in the file name.
- `<YYYYMMDD>` is the local creation date in `Asia/Shanghai` (`CST`, UTC+08:00). The file metadata may keep a full ISO 8601 timestamp for traceability, for example `2027-01-02T10:41:22+08:00`.
- One change batch or release gets one date-named file. Never overwrite or rewrite historical changelog files. If another independent record is needed for the same version on the same date, use `v<version>-<YYYYMMDD>-2.md`, `-3.md`, and so on.
- `changelog/` contains only changelog records matching this naming pattern; do not place README files, drafts, or temporary output in it.
- For an independent extension release, include the extension identity and version in the content (for example `extensionId@1.2.0`) while keeping the repository-level file name based on its version/current root release baseline.

### Required Content

Each changelog file must use this structure and omit empty category headings:

```md
# Celerova v<version> 变更日志

- 版本：`<version>`
- 时间：`<ISO-8601 timestamp with timezone>`
- 变更类型：<重构 / 功能 / 修复 / 文档 / 工程 / 发布>
- 涉及模块：<affected modules and packages>

## 摘要

<short summary of the change and user/developer impact>

## 变更内容

### Added

- <new capabilities>

### Changed

- <behavior, architecture, tooling, or documentation changes>

### Deprecated

- <deprecated capabilities, if any>

### Removed

- <removed capabilities or files>

### Fixed

- <fixes, if any>

### Security

- <security-relevant changes, if any>

## 影响范围

- <affected users, packages, endpoints, configuration, or workflows>
- <breaking changes and migration/rollback guidance; write `无` when not applicable>

## 验证

- <exact commands actually run and their results; never list unexecuted checks>

## 已知限制 / 后续

- <remaining limitations or follow-up work, if any>
```

### Writing Requirements

- Record facts from the actual diff and verification results; do not invent features, fixes, or test results.
- Follow the standard Keep a Changelog categories (`Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`) and omit empty categories.
- Write for users and maintainers: explain behavior, architectural, compatibility, and operational impact; do not dump a raw file list or `git log`.
- Mark breaking changes explicitly and include migration or rollback steps. If there is no compatibility layer, state that directly.
- Include relevant contracts, API paths, extension versions, data/migration changes, configuration changes, and documentation updates.
- Keep the record in Chinese by default; preserve code identifiers, package names, file paths, and command names in English/monospace.
- Do not include secrets, credentials, customer data, or unrelated internal notes.
- A changelog entry is part of the definition of done for every substantial change; do not mark the task complete until the record exists and matches the final verification.

## Validation and Browser E2E

Run focused checks while editing, then the full gate before finishing:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm typecheck
pnpm lint
pnpm test
pnpm check
pnpm test:e2e
pnpm test:visual
pnpm exec vitest run tests/architecture tests/contracts tests/extensions/plugin-lifecycle.test.ts
```

Playwright (`pnpm test:e2e`, `pnpm test:visual`) is the automated regression suite. Agent-run browser end-to-end validation must use the user-designated `ego-browser` skill:

1. Start the app with `pnpm dev` and wait until `http://127.0.0.1:3000` responds.
2. Load the skill with `ego-browser skill`.
3. Use `ego-browser nodejs` and create a TaskSpace, for example:

   ```js
   const task = await createTaskSpace('celerova-browser-e2e')
   const page = task.page('p1')
   await page.goto('http://127.0.0.1:3000/login')
   ```

4. Do not use Playwright APIs inside ego-browser. Use only the TaskSpace/Page APIs documented by `ego-browser` and `page.evaluate()`/`page.fetch()` for page data.
5. Sign in with the demo credentials below, verify the main product pages and key interactions, and check real network behavior:
   - `/workspace`, `/projects`, `/tasks/board`, `/tasks/detail?taskId=seed-1`, `/milestones`, `/messages`, `/members`, `/tasks/settings`, `/settings/themes`
   - `page.fetch('/api/v1/tasks')` returns 200 after login.
   - Browser resource entries use `/api/v1/**` and never `/api/runtime/**`.
6. Finish and close the browser space:

   ```js
   await task.finish({ keep: [] })
   ```

7. Stop the `pnpm dev` process when validation is complete.

Demo credentials: `admin / admin123` (read-write prototype admin); `viewer / viewer123` (read-only; write actions must be rejected with 403).

## General Rules

- Only import public package exports. Deep imports such as `@celerova/*/src/*` are forbidden.
- Base modules must not depend on concrete extensions, plugin packages, or test fixtures.
- Do not edit generated state (`.data/`, `extensions/`, `dist/`, `dist-module/`, `.tmp/`) as source.
- Keep `README.md`, `AGENTS.md`, `docs/task-factor-refactoring-design.md`, `docs/extension-authoring.md`, and the plan aligned with implementation changes.
- Do not commit, create branches, or leave generated artifacts staged unless explicitly requested.
- Do not claim completion if a command fails, is skipped, or browser evidence is missing.
