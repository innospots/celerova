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
  AgentProfileNotFoundError,
  BotTokenNotFoundError,
  RunNotFoundError,
  CommentNotFoundError,
  LabelNotFoundError,
  NavigationEntryNotFoundError,
  NotificationNotFoundError,
  RelationNotFoundError,
  ReviewNotFoundError,
  SavedQueryNotFoundError,
  FieldNotFoundError,
  GuardRejectedError,
  MilestoneNotFoundError,
  IdempotencyConflictError,
  PermissionDeniedError,
  ProjectNotFoundError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from '../store/errors';
import { buildCustomQueryFieldPolicies } from '../store/field-store';
import { getLabelIdsForTask, getLabelIdsForTasks } from '../store/label-store';
import { extractLabelFilter, labelGroupSegmentSql, queryLabelGroups } from './label-query';
import { DEFAULT_ACTOR_ID, DEFAULT_PROJECT_ID, DEFAULT_WORKSPACE_ID } from '../store/migrations';
import {
  buildVisibleProjectScope,
  canEditProjectTasks,
  getPrincipalStatus,
  getWorkspaceRole,
} from '../store/organization-store';
import {
  archiveTaskInTransaction,
  createTaskInTransaction,
  getVisibleTaskContext,
  updateTaskInTransaction,
  type TaskUpdatePatch,
} from '../store/task-store';
import {
  transitionTaskInTransaction,
  type TaskDatabase,
  type TaskTableRow,
} from '../store/sqlite-store';

export interface HandlerResult {
  status: number;
  body: unknown;
}

export interface TaskActorOption {
  actorId?: string;
  workspaceId?: string;
  permissions?: ReadonlySet<string>;
  timeZone?: string;
}

const GROUP_PATH_SEP = '\u0001';
const EMPTY_GROUP_KEY = '__empty__';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function toApiRow(row: TaskTableRow, labelIds?: string[]): Record<string, unknown> {
  const custom = JSON.parse(row.data_json || '{}') as Record<string, unknown>;
  const startDate = row.start_day ?? (typeof custom.startDate === 'string' ? custom.startDate : null);
  const dueDate = row.due_day ?? (typeof custom.endDate === 'string' ? custom.endDate : null);
  return {
    ...custom,
    id: row.id,
    title: row.title,
    code: row.code,
    description: row.description,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    typeId: row.type_id,
    statusId: row.status_id,
    statusCategory: row.status_category,
    priority: row.priority,
    estimate: row.estimate,
    assigneeId: row.assignee_id ?? null,
    executorId: row.assignee_id ?? null,
    ownerId: row.owner_id ?? null,
    dueDate,
    startDate,
    endDate: dueDate,
    version: row.version,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? row.updated_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
    archivedAt: row.archived_at,
    parentId: row.parent_id ?? null,
    ...(labelIds !== undefined ? { labelIds } : {}),
  };
}

export function toErrorResult(err: unknown): HandlerResult {
  if (err instanceof TaskNotFoundError || err instanceof ProjectNotFoundError || err instanceof FieldNotFoundError || err instanceof MilestoneNotFoundError || err instanceof CommentNotFoundError || err instanceof NotificationNotFoundError || err instanceof LabelNotFoundError || err instanceof SavedQueryNotFoundError || err instanceof NavigationEntryNotFoundError || err instanceof ReviewNotFoundError || err instanceof RelationNotFoundError || err instanceof AgentProfileNotFoundError || err instanceof RunNotFoundError || err instanceof BotTokenNotFoundError) {
    return { status: 404, body: { error: 'not_found' } };
  }
  if (err instanceof VersionConflictError) return { status: 409, body: { error: 'version_conflict' } };
  if (err instanceof IdempotencyConflictError) return { status: 409, body: { error: 'idempotency_conflict' } };
  if (err instanceof PermissionDeniedError) return { status: 403, body: { error: 'forbidden', reason: err.message } };
  if (err instanceof GuardRejectedError) return { status: 422, body: { error: 'guard_rejected', reason: err.reason } };
  if (err instanceof ValidationError) return { status: 400, body: { error: 'validation_error', reason: err.reason } };
  if (err instanceof QueryPolicyError) {
    return {
      status: 403,
      body: { error: 'query_policy', reason: err.reason, ...(err.fieldId ? { fieldId: err.fieldId } : {}) },
    };
  }
  if (err instanceof TypeError || err instanceof RangeError) {
    return { status: 400, body: { error: 'invalid_query' } };
  }
  return { status: 500, body: { error: 'internal_error' } };
}

export function createTaskHandlers(deps: {
  db: TaskDatabase;
  scheme: StatusSchemeDefinition;
  schemesByType?: Record<string, StatusSchemeDefinition>;
  fields: QueryFieldPolicy[];
  searchColumns: string[];
  actor?: TaskActorOption;
}) {
  const actor: QueryActorContext = {
    actorId: deps.actor?.actorId ?? DEFAULT_ACTOR_ID,
    permissions: deps.actor?.permissions ?? new Set(['task.read']),
    timeZone: deps.actor?.timeZone ?? 'Asia/Shanghai',
  };
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;
  const db = deps.db;

  const authError = (): HandlerResult | null => {
    const status = getPrincipalStatus(db, actor.actorId);
    if (!status || status !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actor.actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return null;
  };

  const schemeForType = (typeId: string): StatusSchemeDefinition =>
    deps.schemesByType?.[typeId] ?? deps.scheme;

  const countAndTotals = (whereSql: string, params: unknown[]) => {
    const rowCount = (db.prepare(`SELECT COUNT(*) AS c FROM task WHERE ${whereSql}`).get(...params) as { c: number }).c;
    const est = (db.prepare(`SELECT SUM(estimate) AS est FROM task WHERE ${whereSql}`).get(...params) as { est: number | null }).est;
    const categoryRows = db.prepare(`SELECT id, status_category AS statusCategory FROM task WHERE ${whereSql}`).all(...params) as Array<{ id: string; statusCategory: string }>;
    const summary = computeProgressSummary(categoryRows);
    return { rowCount, totals: { estimate: est ?? null }, summary };
  };

  const queryRows = (whereSql: string, orderBySql: string, params: unknown[], limit: number, offset: number) => {
    const order = orderBySql ? `${orderBySql}, id ASC` : 'id ASC';
    const sql = `SELECT * FROM task WHERE ${whereSql} ORDER BY ${order} LIMIT ? OFFSET ?`;
    const rows = db.prepare(sql).all(...params, limit, offset) as TaskTableRow[];
    const labelMap = getLabelIdsForTasks(db, rows.map((r) => r.id));
    return rows.map((r) => toApiRow(r, labelMap.get(r.id) ?? []));
  };

  const handleQuery = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    if (!isPlainObject(body)) return { status: 400, body: { error: 'invalid_body' } };
    const spec = body as QuerySpec;
    if (spec.groupKey !== undefined && typeof spec.groupKey !== 'string') {
      return { status: 400, body: { error: 'invalid_query' } };
    }
    if (spec.groupBy !== undefined && !Array.isArray(spec.groupBy)) {
      return { status: 400, body: { error: 'invalid_query' } };
    }
    try {
      const labelGroup = spec.groupBy !== undefined && spec.groupBy.includes('labelIds');
      if (labelGroup && (spec.groupBy!.length !== 1)) {
        throw new QueryPolicyError('group_by_label_only', 'labelIds');
      }
      const labelOut: { sqlParts: string[]; params: unknown[] } = { sqlParts: [], params: [] };
      const restFilter = extractLabelFilter(spec.filter, labelOut);
      const cleanSpec: QuerySpec = {
        ...spec,
        ...(spec.filter !== undefined ? { filter: restFilter } : {}),
        ...(labelGroup ? { groupBy: undefined, groupKey: undefined } : {}),
      };
      const fields = [...deps.fields, ...buildCustomQueryFieldPolicies(db, workspaceId)];
      const compiled = compileQuerySpec(cleanSpec, fields, actor, {
        searchColumns: deps.searchColumns,
        maxLimit: 200,
      });
      const scope = buildVisibleProjectScope(workspaceId, actor.actorId);
      const labelSql = labelOut.sqlParts.length > 0 ? labelOut.sqlParts.join(' AND ') : '';
      const whereSql = `(${scope.sql}) AND (${compiled.whereSql})${labelSql ? ` AND (${labelSql})` : ''}`;
      const params = [...scope.params, ...compiled.params, ...labelOut.params];
      const { orderBySql, limit, offset } = compiled;
      const global = countAndTotals(whereSql, params);

      if (labelGroup) {
        if (spec.groupKey === undefined) {
          const groups = queryLabelGroups(db, { workspaceId, whereSql, params });
          return { status: 200, body: { rows: [], rowCount: global.rowCount, totals: global.totals, summary: global.summary, groups, groupTotalMode: 'multi-value-occurrences' } };
        }
        const seg = labelGroupSegmentSql(spec.groupKey);
        const childWhere = `(${whereSql}) AND (${seg.sql})`;
        const childParams = seg.isEmpty ? [...params] : [...params, ...seg.params];
        const childRowCount = (db.prepare(`SELECT COUNT(*) AS c FROM task WHERE ${childWhere}`).get(...childParams) as { c: number }).c;
        const rows = queryRows(childWhere, orderBySql, childParams, limit, offset);
        return { status: 200, body: { rows, rowCount: childRowCount, totals: global.totals, summary: global.summary } };
      }

      const isGrouped = compiled.groupByColumns.length > 0 && spec.groupBy !== undefined && spec.groupBy.length > 0;

      if (isGrouped && spec.groupKey === undefined) {
        const col0 = compiled.groupByColumns[0]!;
        const groupRows = db
          .prepare(`SELECT ${col0} AS gval, COUNT(*) AS cnt, SUM(estimate) AS est FROM task WHERE ${whereSql} GROUP BY ${col0}`)
          .all(...params) as Array<{ gval: unknown; cnt: number; est: number | null }>;
        const groups = groupRows.map((g) => {
          const isEmpty = g.gval === null || g.gval === undefined || g.gval === '';
          return {
            key: isEmpty ? EMPTY_GROUP_KEY : String(g.gval),
            value: isEmpty ? null : (g.gval as string | number),
            label: isEmpty ? 'Unset' : String(g.gval),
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
        const childRowCount = (db.prepare(`SELECT COUNT(*) AS c FROM task WHERE ${childWhere}`).get(...childParams) as { c: number }).c;
        const rows = queryRows(childWhere, orderBySql, childParams, limit, offset);
        return { status: 200, body: { rows, rowCount: childRowCount, totals: global.totals, summary: global.summary } };
      }

      const rows = queryRows(whereSql, orderBySql, params, limit, offset);
      return { status: 200, body: { rows, rowCount: global.rowCount, totals: global.totals, summary: global.summary } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateTask = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const rawType = body.typeId === undefined ? 'Task' : body.typeId;
      if (typeof rawType !== 'string' || !rawType.trim()) throw new ValidationError('invalid_task_type');
      let typeId = rawType.trim();
      if (deps.schemesByType) {
        const foundKey = Object.keys(deps.schemesByType).find((key) => key.toLowerCase() === typeId.toLowerCase());
        if (!foundKey) throw new ValidationError('invalid_task_type');
        typeId = foundKey;
      }
      const rawProjectId = body.projectId === undefined ? DEFAULT_PROJECT_ID : body.projectId;
      if (typeof rawProjectId !== 'string' || !rawProjectId) throw new ValidationError('invalid_project_id');

      let idempotencyKey: string | undefined;
      if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
        if (typeof body.idempotencyKey !== 'string' || !body.idempotencyKey.trim()) {
          throw new ValidationError('invalid_idempotency_key');
        }
        idempotencyKey = body.idempotencyKey.trim();
      }

      const result = createTaskInTransaction(db, {
        workspaceId,
        projectId: rawProjectId,
        typeId,
        title: typeof body.title === 'string' ? body.title : '',
        description: body.description === undefined ? undefined : String(body.description),
        priority: body.priority as string | undefined,
        ownerId: body.ownerId as string | null | undefined,
        executorId: (body.executorId ?? body.assigneeId) as string | null | undefined,
        startDate: (body.startDate ?? body.startDay) as string | null | undefined,
        dueDate: (body.dueDate ?? body.dueDay) as string | null | undefined,
        estimate: body.estimate as number | null | undefined,
        data: body.data as Record<string, unknown> | undefined,
        actorId: actor.actorId,
        scheme: schemeForType(typeId),
        idempotencyKey,
      });
      return {
        status: result.replayed ? 200 : 201,
        body: {
          task: toApiRow(result.row),
          ...(result.replayed ? { idempotentReplay: true } : {}),
        },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetTask = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const found = getVisibleTaskContext(db, taskId, actor.actorId);
    if (!found) return { status: 404, body: { error: 'not_found' } };
    return { status: 200, body: { task: toApiRow(found.row, getLabelIdsForTask(db, found.row.id)) } };
  };

  const handleUpdateTask = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      const rawPatch = body.patch === undefined ? body : body.patch;
      if (!isPlainObject(rawPatch)) throw new ValidationError('invalid_patch');

      const patch: TaskUpdatePatch = {};
      if ('title' in rawPatch) patch.title = rawPatch.title as string;
      if ('description' in rawPatch) patch.description = rawPatch.description as string;
      if ('priority' in rawPatch) patch.priority = rawPatch.priority as string;
      if ('estimate' in rawPatch) patch.estimate = rawPatch.estimate as number | null;
      if ('ownerId' in rawPatch) patch.ownerId = rawPatch.ownerId as string | null;
      if ('executorId' in rawPatch || 'assigneeId' in rawPatch) {
        patch.executorId = ('executorId' in rawPatch ? rawPatch.executorId : rawPatch.assigneeId) as string | null;
      }
      if ('startDate' in rawPatch || 'startDay' in rawPatch || 'start' in rawPatch) {
        patch.startDate = ('startDate' in rawPatch ? rawPatch.startDate : 'startDay' in rawPatch ? rawPatch.startDay : rawPatch.start) as string | null;
      }
      if ('dueDate' in rawPatch || 'dueDay' in rawPatch || 'end' in rawPatch) {
        patch.dueDate = ('dueDate' in rawPatch ? rawPatch.dueDate : 'dueDay' in rawPatch ? rawPatch.dueDay : rawPatch.end) as string | null;
      }
      if ('data' in rawPatch) patch.data = rawPatch.data as Record<string, unknown>;

      const row = updateTaskInTransaction(db, {
        taskId,
        expectedVersion: body.expectedVersion,
        actorId: actor.actorId,
        patch,
      });
      return { status: 200, body: { task: toApiRow(row, getLabelIdsForTask(db, row.id)) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleArchiveTask = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body) || typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      const result = archiveTaskInTransaction(db, {
        taskId,
        expectedVersion: body.expectedVersion,
        actorId: actor.actorId,
      });
      return { status: 200, body: { ok: true, ...result } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const commandTaskId = (cmd: Record<string, unknown>): string | null => {
    if (typeof cmd.itemId === 'string' && cmd.itemId.length > 0) return cmd.itemId;
    if (typeof cmd.taskId === 'string' && cmd.taskId.length > 0) return cmd.taskId;
    return null;
  };

  const handleCommand = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    if (!isPlainObject(body)) return { status: 400, body: { error: 'invalid_body' } };
    const cmd = body;

    if (cmd.type === 'task.create') {
      const { type: _type, ...fields } = cmd;
      return handleCreateTask(fields);
    }
    if (cmd.type === 'task.update') {
      const id = commandTaskId(cmd);
      if (!id) return { status: 400, body: { error: 'invalid_command_fields' } };
      const { type: _t, itemId: _i, taskId: _tid, ...fields } = cmd;
      return handleUpdateTask(id, fields);
    }
    if (cmd.type === 'task.archive') {
      const id = commandTaskId(cmd);
      if (!id) return { status: 400, body: { error: 'invalid_command_fields' } };
      return handleArchiveTask(id, { expectedVersion: cmd.expectedVersion });
    }
    if (cmd.type === 'task.reschedule') {
      const id = commandTaskId(cmd);
      if (!id) return { status: 400, body: { error: 'invalid_command_fields' } };
      const res = handleUpdateTask(id, {
        expectedVersion: cmd.expectedVersion,
        patch: { startDate: cmd.start ?? cmd.startDate, dueDate: cmd.end ?? cmd.dueDate },
      });
      if (res.status !== 200) return res;
      const task = (res.body as { task: Record<string, unknown> }).task;
      return { status: 200, body: { ok: true, taskId: id, version: task.version, task } };
    }

    if (cmd.type !== 'task.move') return { status: 400, body: { error: 'unsupported_command' } };
    if (
      typeof cmd.itemId !== 'string' ||
      cmd.itemId.length === 0 ||
      typeof cmd.targetColumnKey !== 'string' ||
      cmd.targetColumnKey.length === 0 ||
      typeof cmd.expectedVersion !== 'number' ||
      !Number.isFinite(cmd.expectedVersion)
    ) {
      return { status: 400, body: { error: 'invalid_command_fields' } };
    }

    const found = getVisibleTaskContext(db, cmd.itemId, actor.actorId);
    if (!found) return { status: 404, body: { error: 'not_found' } };
    if (!canEditProjectTasks(db, found.project, actor.actorId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'task.update.forbidden' } };
    }

    const scheme = schemeForType(found.row.type_id);
    const enabledStatuses = scheme.statuses.filter((s) => s.enabled !== false);
    const targetStatus =
      enabledStatuses.find((s) => s.id === cmd.targetColumnKey) ??
      enabledStatuses.find((s) => s.category === cmd.targetColumnKey);
    if (!targetStatus) return { status: 422, body: { error: 'invalid_target_column' } };

    try {
      const result = transitionTaskInTransaction(db, {
        taskId: cmd.itemId,
        toStatusId: targetStatus.id,
        expectedVersion: cmd.expectedVersion,
        actorId: actor.actorId,
        actorPermissions: actor.permissions,
        scheme,
      });
      return { status: 200, body: { ok: true, ...result } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return {
    handleQuery,
    handleCommand,
    handleCreateTask,
    handleGetTask,
    handleUpdateTask,
    handleArchiveTask,
  };
}
