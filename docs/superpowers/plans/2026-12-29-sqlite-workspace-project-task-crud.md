# SQLite Workspace, Project and Task CRUD Implementation Plan

> **For agentic workers:** Execute inline task-by-task with TDD. Steps use checkbox (`- [x]`) syntax for tracking. Do not run `git commit` (not requested by the user).

**Goal:** Add versioned SQLite migrations, workspace/principal/project/membership models, role- and scope-aware task/project CRUD commands with optimistic locking, idempotency and transactional activity/audit/outbox writes, and `/api/v1` REST routes in both the root Next app and `apps/web-shell`.

**Architecture:** Keep SQLite (`better-sqlite3`) behind store modules in `src/modules/store/`; organization and project permission rules live in `organization-store.ts`, task write transactions in `task-store.ts`, and HTTP-independent command/query handlers in `src/modules/server/`. Thin Next.js Route Handlers call the shared handlers. Existing `/api/tasks/query` and `/api/tasks/commands` keep their contracts so the current board and `/poc` continue to work.

**Tech Stack:** Next.js 16.5.3 App Router Route Handlers, TypeScript strict, `better-sqlite3` 11, Vitest 3.

## Global Constraints

- Follow Next 16 Route Handler docs already read: `params` is `Promise<{ id: string }>`; handlers use Web `Request`/`Response`; runtime is Node.js.
- Preserve all pre-existing uncommitted frontend changes and untracked user files; never run `git add`, `git commit`, `git checkout` or `git reset`.
- Default workspace `'ws-default'`, default project `'proj-default'`, default actor `'u-demo-1'` are seeded by migration so existing installs and tests upgrade cleanly.
- `task` table keeps `assignee_id` as physical executor column and exposes `assigneeId` and `executorId` in API rows.
- Task creation requires only `title`; server derives `status_id`/`status_category` from the task type's status scheme and sets `priority='normal'`, `version=1`, immutable `created_by`.
- Private projects are invisible to workspace members (including workspace admins) unless they are project owner or `project_member`; project editors/admins/owner can create and edit tasks, viewers cannot. Archived projects/tasks cannot be modified.
- Never touch the real `.data/tasks.sqlite` during verification: smoke tests use a temp `TASK_DB_PATH`, plus a temp copy of `.data/tasks.sqlite` to verify upgrade migration.

## File Structure

- `src/modules/store/migrations.ts` — `schema_migration` ledger + ordered transactional migrations, idempotent column additions and legacy data backfill.
- `src/modules/store/sqlite-store.ts` — call migrations from `openTaskDatabase`, extend `TaskTableRow` and `seedTaskRow`, keep `transitionTaskInTransaction` compatible while exposing new columns in guard values and setting `completed_at`.
- `src/modules/store/organization-store.ts` — principal/membership/project/project_member reads and writes, visibility/edit/manage permission predicates, SQL scope fragment for task queries.
- `src/modules/store/task-store.ts` — `createTaskInTransaction`, `updateTaskInTransaction`, `archiveTaskInTransaction`, `findVisibleTaskById` with idempotency record handling and reserved custom-data key protection.
- `src/modules/server/presets.ts` — add `PRESET_SCHEMES_BY_TYPE` lookup.
- `src/modules/server/query-fields.ts` — add policies for `projectId`, `typeId`, `statusId`, `ownerId`, `updatedAt`, `createdAt`.
- `src/modules/server/task-handlers.ts` — scope-filter `handleQuery`, scheme-by-type `task.move`, support `task.reschedule` and `task.create/update/archive`; expose `handleCreateTask`, `handleGetTask`, `handleUpdateTask`, `handleArchiveTask`.
- `src/modules/server/project-handlers.ts` — `createProjectHandlers` for list/get/create/update/addMember.
- `src/modules/server/default-handlers.ts` — keep singleton task handlers, add `getDefaultTaskDatabase` and `getDefaultProjectHandlers`, seed default membership context.
- Root and `apps/web-shell` `/api/v1/...` Route Handlers for projects and tasks.

### Task 1: Versioned migrations and organization store

**Files:**
- Create: `src/modules/store/migrations.ts`, `src/modules/store/organization-store.ts`
- Modify: `src/modules/store/sqlite-store.ts`
- Test: `tests/migrations-and-organization.test.ts`

**Interfaces:**
- `runTaskMigrations(db: Database.Database): void` records versions in `schema_migration`.
- `openTaskDatabase(path)` runs all migrations; existing legacy DBs retain rows and get non-null `workspace_id`, `project_id`, `type_id`, `code`.
- `upsertWorkspaceMember(db, { workspaceId, principalId, kind?, name?, role, now? })`, `setProjectMember(db, { projectId, principalId, role, now? })`.
- `getWorkspaceRole(db, actorId, workspaceId)`, `getProjectRole(db, projectId, actorId)` (returns null for disabled principals).
- `canReadProject(db, project, actorId)`, `canEditProjectTasks(db, project, actorId)`, `canManageProject(db, project, actorId)`, `canCreateProjectInWorkspace(db, workspaceId, actorId)`.
- `buildVisibleProjectScope(workspaceId, actorId): { sql: string; params: unknown[] }` filters `task` rows to non-archived rows in accessible non-archived projects of that workspace.
- `listVisibleProjects(db, workspaceId, actorId, opts?)`, `createProjectRecord(db, input)`, `updateProjectRecord(db, input)`, `projectToApi(project)`.

- [x] **Step 1: Write failing tests** in `tests/migrations-and-organization.test.ts`:
  - Fresh DB has all migration rows and creates default workspace/principal/project/membership; running `runTaskMigrations` twice is idempotent.
  - Simulate a legacy v1 DB by creating the old 4 tables and inserting a task before migrations; opening with `openTaskDatabase` backfills `workspace_id='ws-default'`, `project_id='proj-default'`, `type_id='Task'`, unique `code`, `created_by`, `owner_id`, `created_at` and preserves row/version/activity counts.
  - Private project read/edit rules: owner/admin/editor/viewer roles behave per matrix; public project readable by ordinary workspace member but not editable by viewer; workspace `owner` without project membership cannot read a private project; disabled principal gets null role.

- [x] **Step 2: Verify tests fail** with `pnpm exec vitest run tests/migrations-and-organization.test.ts` (module not found).

- [x] **Step 3: Implement migrations, store updates and organization store** until tests pass and `tests/sqlite-transaction.test.ts` stays green.

### Task 2: Task CRUD transactions, scope query and handler commands

**Files:**
- Create: `src/modules/store/task-store.ts`
- Modify: `src/modules/server/presets.ts`, `src/modules/server/query-fields.ts`, `src/modules/server/task-handlers.ts`, `src/modules/server/default-handlers.ts`
- Test: `tests/task-crud-handlers.test.ts` and keep `tests/api-handlers.test.ts` passing.

**Interfaces:**
- `createTaskInTransaction(db, input)` input fields: `workspaceId, projectId, typeId, title, description?, priority?, ownerId?, executorId?, startDate?, dueDate?, estimate?, data?, actorId, scheme, idempotencyKey?, now?`; returns updated `TaskTableRow` plus `replayed: boolean`.
- `updateTaskInTransaction(db, { taskId, expectedVersion, actorId, patch, now? })` returns `TaskTableRow`.
- `archiveTaskInTransaction(db, { taskId, expectedVersion, actorId, now? })` returns `{ taskId: string; version: number }`.
- Handler returns `{ handleQuery, handleCommand, handleCreateTask, handleGetTask, handleUpdateTask, handleArchiveTask }`.
- `handleCreateTask(body)` accepts title-only body and returns `{ status: 201, body: { task } }` (or 200 with `idempotentReplay: true` for same key + same normalized payload; same key + different payload returns 409 `idempotency_conflict`). Missing title -> 400, missing `expectedVersion` on update/archive -> 400, stale version -> 409, viewer edit -> 403, invisible task/project -> 404.
- `handleCommand` supports `task.create`, `task.update`, `task.archive`, `task.reschedule` (`itemId|taskId`, `start|startDate`, `end|endDate`, `expectedVersion`) and `task.move` with type-specific scheme and scope/permission checks.

- [x] **Step 1: Write failing tests** covering title-only defaults and type-scheme routing (`Bug` -> `scheme-bug`), server-derived status category, priority `'none'` accepted, `createdBy` immutable on update, `executorId`/`assigneeId` alias, custom data projection upsert, duplicate `idempotencyKey` returning same task and conflicting reuse returning 409, activity/outbox/audit rows in same transaction, cross-project invisible query/get/update, viewer 403 on create/update/move, space admin private-project isolation, `task.reschedule` persistence, `task.archive` removing row from default query and blocking further edits.
- [x] **Step 2: Run tests and confirm RED.**
- [x] **Step 3: Implement store and handler changes.**
- [x] **Step 4: Run `tests/task-crud-handlers.test.ts`, `tests/api-handlers.test.ts`, `tests/sqlite-transaction.test.ts` and confirm PASS.**

### Task 3: Project handlers and `/api/v1` REST routes in both Next apps

**Files:**
- Create: `src/modules/server/project-handlers.ts`
- Create root routes: `src/app/api/v1/projects/route.ts`, `src/app/api/v1/projects/[id]/route.ts`, `src/app/api/v1/projects/[id]/members/route.ts`, `src/app/api/v1/tasks/route.ts`, `src/app/api/v1/tasks/[id]/route.ts`
- Create matching routes under `apps/web-shell/src/app/api/v1/...`
- Modify: `apps/web-shell/src/backend/task-handlers.ts` (add `getShellProjectHandlers`), `src/modules/server/default-handlers.ts`
- Test: `tests/v1-routes.test.ts`

**Interfaces / routes:**
- `GET/POST /api/v1/projects`, `GET/PATCH /api/v1/projects/[id]`, `POST /api/v1/projects/[id]/members`.
- `GET/POST /api/v1/tasks` (GET query params `limit`, `offset`, `search`, `projectId`, `typeId`, `statusCategory` -> `handleQuery`; POST task fields -> `handleCreateTask`).
- `GET/PATCH/DELETE /api/v1/tasks/[id]` (`PATCH` requires body `expectedVersion`; `DELETE` accepts body `expectedVersion` or `?expectedVersion=`).
- Route handlers delegate to default handlers (which still use server-side default actor `'u-demo-1'` until session integration step); direct handlers accept injected `actor.actorId` for authorization tests.

- [x] **Step 1: Write failing route tests** importing root route modules with Web `Request` (temp `TASK_DB_PATH`, global handler cache reset per test): project create/get/list/update/member add, title-only task POST 201, duplicate POST with `idempotencyKey` not duplicating row, task PATCH version conflict 409 then success, GET 404 for nonexistent task, DELETE archive removing from subsequent GET.
- [x] **Step 2: Run tests and confirm RED.**
- [x] **Step 3: Implement project handlers and all root + web-shell route files.**
- [x] **Step 4: Verify routes tests PASS.**

### Task 4: Full verification and legacy DB upgrade rehearsal

- [x] Run `pnpm test` (all root and package tests PASS).
- [x] Run `pnpm typecheck`, `cd apps/web-shell && pnpm exec tsc --noEmit`, and `packages/task-app` typecheck.
- [x] Run Node verification script: copy `.data/tasks.sqlite` to a temp file, open via `openTaskDatabase` to prove legacy upgrade works and preserves all 7 seed tasks, then run direct HTTP smoke against `web-shell` dev server using a separate temp `TASK_DB_PATH` for `/api/v1/projects`, `/api/v1/tasks` and legacy `/api/tasks/query` + `task.move`.
- [x] Confirm `git status --short` contains no unexpected generated/tracked changes beyond intended files and pre-existing user edits.
