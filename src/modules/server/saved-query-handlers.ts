import type { QuerySpec, FilterAstNode } from '@celerova/task-core';
import { SavedQueryNotFoundError, ValidationError } from '../store/errors';
import {
  createSavedQuery,
  deleteSavedQuery,
  evaluateSavedQueryHealth,
  getVisibleSavedQuery,
  listSavedQueries,
  serializeSavedQuery,
  updateSavedQuery,
  type SavedQueryDefaultView,
  type SavedQueryShare,
} from '../store/saved-query-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from './presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from './query-fields';
import { createTaskHandlers, toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createSavedQueryHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const authError = (): HandlerResult | null => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return null;
  };

  const handleListSavedQueries = (opts?: { scope?: 'all' | 'mine' | 'team' }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (opts?.scope !== undefined && !['all', 'mine', 'team'].includes(opts.scope)) throw new ValidationError('invalid_scope');
      const list = listSavedQueries(db, { workspaceId, actorId, scope: opts?.scope });
      return { status: 200, body: { savedQueries: list.map((r) => serializeSavedQuery(db, r, actorId)) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateSavedQuery = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const record = createSavedQuery(db, {
        workspaceId, actorId,
        name: typeof body.name === 'string' ? body.name : '',
        icon: (body.icon as string | null | undefined) ?? null,
        share: body.share as SavedQueryShare | undefined,
        projectIds: body.projectIds as string[] | undefined,
        filter: body.filter === undefined ? undefined : (body.filter as FilterAstNode | null),
        sort: body.sort as Parameters<typeof createSavedQuery>[1]['sort'],
        groupBy: body.groupBy as string[] | undefined,
        defaultView: body.defaultView as SavedQueryDefaultView | undefined,
        layout: body.layout as Record<string, unknown> | undefined,
      });
      return { status: 201, body: { savedQuery: serializeSavedQuery(db, record, actorId) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetSavedQuery = (id: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const record = getVisibleSavedQuery(db, workspaceId, id, actorId);
    if (!record) return { status: 404, body: { error: 'not_found' } };
    return { status: 200, body: { savedQuery: serializeSavedQuery(db, record, actorId) } };
  };

  const handleUpdateSavedQuery = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) throw new ValidationError('expected_version_required');
      const record = updateSavedQuery(db, {
        workspaceId, id, actorId, expectedVersion: body.expectedVersion,
        name: body.name as string | undefined,
        icon: body.icon as string | null | undefined,
        share: body.share as SavedQueryShare | undefined,
        projectIds: body.projectIds as string[] | undefined,
        filter: body.filter === undefined ? undefined : (body.filter as FilterAstNode | null),
        sort: body.sort as Parameters<typeof updateSavedQuery>[1]['sort'],
        groupBy: body.groupBy as string[] | undefined,
        defaultView: body.defaultView as SavedQueryDefaultView | undefined,
        layout: body.layout as Record<string, unknown> | undefined,
      });
      return { status: 200, body: { savedQuery: serializeSavedQuery(db, record, actorId) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleDeleteSavedQuery = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      if (typeof plain.expectedVersion !== 'number' || !Number.isFinite(plain.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      deleteSavedQuery(db, { workspaceId, id, actorId, expectedVersion: plain.expectedVersion });
      return { status: 200, body: { ok: true, id } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleExecuteSavedQuery = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const record = getVisibleSavedQuery(db, workspaceId, id, actorId);
      if (!record) throw new SavedQueryNotFoundError(id);
      const health = evaluateSavedQueryHealth(db, record);
      if (!health.valid) {
        return { status: 422, body: { error: 'guard_rejected', reason: 'saved_query_invalid', issues: health.issues } };
      }

      const plain = isPlainObject(body) ? body : {};
      if (plain.limit !== undefined && typeof plain.limit !== 'number') throw new ValidationError('invalid_limit');
      if (plain.offset !== undefined && typeof plain.offset !== 'number') throw new ValidationError('invalid_offset');
      if (plain.groupKey !== undefined && typeof plain.groupKey !== 'string') throw new ValidationError('invalid_group_key');

      const scopeCond: FilterAstNode | undefined = record.projectIds.length > 0
        ? { kind: 'cond', fieldId: 'projectId', op: 'in', value: record.projectIds }
        : undefined;
      let filter: FilterAstNode | undefined = record.filter ?? undefined;
      if (filter && scopeCond) filter = { kind: 'group', op: 'and', children: [filter, scopeCond] };
      else if (scopeCond) filter = scopeCond;

      const spec: QuerySpec = {
        ...(filter ? { filter } : {}),
        sort: record.sort,
        ...(record.groupBy.length > 0 ? { groupBy: record.groupBy } : {}),
        ...(plain.limit !== undefined ? { limit: plain.limit as number } : {}),
        ...(plain.offset !== undefined ? { offset: plain.offset as number } : {}),
        ...(plain.groupKey !== undefined ? { groupKey: plain.groupKey as string } : {}),
      };

      // 用当前请求 actorId 执行：currentUser 解析为当前执行人，项目可见范围按当前人裁剪
      const executor = createTaskHandlers({
        db,
        scheme: DEFAULT_SCHEME,
        schemesByType: PRESET_SCHEMES_BY_TYPE,
        fields: POC_QUERY_FIELDS,
        searchColumns: POC_SEARCH_COLUMNS,
        actor: { actorId, workspaceId },
      });
      const result = executor.handleQuery(spec);
      return result;
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return {
    handleListSavedQueries,
    handleCreateSavedQuery,
    handleGetSavedQuery,
    handleUpdateSavedQuery,
    handleDeleteSavedQuery,
    handleExecuteSavedQuery,
  };
}
