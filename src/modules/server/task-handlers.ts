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
    if (!body || typeof body !== 'object' || Array.isArray(body)) return { status: 400, body: { error: 'invalid_body' } };
    const spec = body as QuerySpec;
    if (spec.groupKey !== undefined && typeof spec.groupKey !== 'string') {
      return { status: 400, body: { error: 'invalid_query' } };
    }
    if (spec.groupBy !== undefined && !Array.isArray(spec.groupBy)) {
      return { status: 400, body: { error: 'invalid_query' } };
    }
    try {
      const compiled = compileQuerySpec(spec, deps.fields, actor, {
        searchColumns: deps.searchColumns,
        maxLimit: 200,
      });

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
        const childRowCount = (
          db.prepare(`SELECT COUNT(*) AS c FROM task WHERE ${childWhere}`).get(...childParams) as { c: number }
        ).c;
        const rows = queryRows(childWhere, orderBySql, childParams, limit, offset);
        return {
          status: 200,
          body: { rows, rowCount: childRowCount, totals: global.totals, summary: global.summary },
        };
      }

      const rows = queryRows(whereSql, orderBySql, params, limit, offset);
      return { status: 200, body: { rows, rowCount: global.rowCount, totals: global.totals, summary: global.summary } };
    } catch (err) {
      if (err instanceof QueryPolicyError) {
        return {
          status: 403,
          body: { error: 'query_policy', reason: err.reason, ...(err.fieldId ? { fieldId: err.fieldId } : {}) },
        };
      }
      if (err instanceof TypeError || err instanceof RangeError) {
        return { status: 400, body: { error: 'invalid_query' } };
      }
      throw err;
    }
  };

  const handleCommand = (body: unknown): HandlerResult => {
    if (!body || typeof body !== 'object') return { status: 400, body: { error: 'invalid_body' } };
    const cmd = body as Record<string, unknown>;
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

    const enabledStatuses = deps.scheme.statuses.filter((s) => s.enabled !== false);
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
        scheme: deps.scheme,
      });
      return { status: 200, body: { ok: true, ...result } };
    } catch (err) {
      if (err instanceof VersionConflictError) return { status: 409, body: { error: 'version_conflict' } };
      if (err instanceof GuardRejectedError) return { status: 422, body: { error: 'guard_rejected', reason: err.reason } };
      if (err instanceof TaskNotFoundError) return { status: 404, body: { error: 'not_found' } };
      return { status: 500, body: { error: 'internal_error' } };
    }
  };

  return { handleQuery, handleCommand };
}
