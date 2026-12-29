import { ValidationError } from '../store/errors';
import { buildCustomQueryFieldPolicies } from '../store/field-store';
import {
  deleteNavigationEntryRecord,
  listNavigationEntriesForOwner,
  updateNavigationEntryRecord,
  upsertNavigationPin,
  type NavigationEntryRecord,
  type NavigationKind,
} from '../store/navigation-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { canReadProject, getPrincipalStatus, getProjectById, getWorkspaceRole } from '../store/organization-store';
import { getMilestoneRecord } from '../store/milestone-store';
import { getVisibleSavedQuery } from '../store/saved-query-store';
import { evaluateSavedQueryHealth } from '../store/saved-query-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from './presets';
import { POC_QUERY_FIELDS, POC_SEARCH_COLUMNS } from './query-fields';
import { createTaskHandlers, toErrorResult, type HandlerResult } from './task-handlers';

const DIMENSION_LABELS: Record<string, string> = {
  priority: '优先级',
  statusCategory: '状态类别',
  statusId: '状态',
  typeId: '任务类型',
  assignee: '负责人',
  ownerId: '任务负责人',
  dueDate: '截止日期',
  startDate: '开始日期',
  labelIds: '任务标签',
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createNavigationHandlers(deps: {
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

  const policies = () => [...POC_QUERY_FIELDS, ...buildCustomQueryFieldPolicies(db, workspaceId)];
  const dimensionLabel = (fieldId: string) =>
    DIMENSION_LABELS[fieldId] ?? policies().find((p) => p.fieldId === fieldId)?.fieldId ?? fieldId;

  const isDimensionFilterable = (fieldId: string) => {
    if (fieldId === 'labelIds') return true;
    const p = policies().find((x) => x.fieldId === fieldId);
    return Boolean(p && p.contexts.includes('filter'));
  };
  const isDimensionGroupable = (fieldId: string) => {
    if (fieldId === 'labelIds') return true;
    const p = policies().find((x) => x.fieldId === fieldId);
    return Boolean(p && p.contexts.includes('group'));
  };

  const baseEntryApi = (r: NavigationEntryRecord): Record<string, unknown> => ({
    id: r.id,
    kind: r.kind,
    refId: r.refId,
    fieldId: r.fieldId,
    title: r.title,
    sortOrder: r.sortOrder,
    defaultView: r.defaultView,
    version: r.version,
    ...(r.kind === 'dimension' && r.refId !== '' ? { value: r.refId } : {}),
  });

  const handlePin = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const kind = body.kind as NavigationKind;
      if (!['savedQuery', 'dimension', 'milestone'].includes(kind)) throw new ValidationError('invalid_navigation_kind');
      const defaultView = body.defaultView as string | undefined;
      if (defaultView !== undefined && !['board', 'list', 'table'].includes(defaultView)) throw new ValidationError('invalid_default_view');
      const customTitle = typeof body.title === 'string' && body.title.trim() ? body.title.trim() : undefined;

      let refId = '';
      let fieldId = '';
      let defaultTitle = '';

      if (kind === 'savedQuery') {
        if (typeof body.refId !== 'string' || !body.refId) throw new ValidationError('invalid_ref_id');
        const sq = getVisibleSavedQuery(db, workspaceId, body.refId, actorId);
        if (!sq) return { status: 404, body: { error: 'not_found' } };
        refId = sq.id;
        defaultTitle = sq.name;
      } else if (kind === 'milestone') {
        if (typeof body.refId !== 'string' || !body.refId) throw new ValidationError('invalid_ref_id');
        const ms = getMilestoneRecord(db, body.refId);
        const project = ms ? getProjectById(db, ms.projectId) : null;
        if (!ms || !project || project.status !== 'active' || !canReadProject(db, project, actorId)) {
          return { status: 404, body: { error: 'not_found' } };
        }
        refId = ms.id;
        defaultTitle = ms.title;
      } else {
        if (typeof body.fieldId !== 'string' || !isDimensionFilterable(body.fieldId)) {
          throw new ValidationError('invalid_dimension_field');
        }
        fieldId = body.fieldId;
        const dimName = dimensionLabel(fieldId);
        if (body.value !== undefined) {
          if (typeof body.value !== 'string' || !body.value) throw new ValidationError('invalid_dimension_value');
          refId = body.value;
          defaultTitle = `${dimName} / ${body.value}`;
        } else {
          defaultTitle = dimName;
        }
      }

      const result = upsertNavigationPin(db, {
        workspaceId, actorId, kind, refId, fieldId,
        title: customTitle ?? defaultTitle, defaultView,
      });
      return { status: 200, body: { entry: baseEntryApi(result.entry) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListNavigation = (): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const rows = listNavigationEntriesForOwner(db, workspaceId, actorId);
      const entries = rows.map((r) => {
        const base = baseEntryApi(r);
        if (r.kind === 'savedQuery') {
          const sq = getVisibleSavedQuery(db, workspaceId, r.refId, actorId);
          if (!sq) return { ...base, broken: true, resolvedLabel: '已失效的过滤标签' };
          return { ...base, broken: false, resolvedLabel: sq.name, health: evaluateSavedQueryHealth(db, sq) };
        }
        if (r.kind === 'milestone') {
          const ms = getMilestoneRecord(db, r.refId);
          const project = ms ? getProjectById(db, ms.projectId) : null;
          if (!ms || ms.archivedAt !== null || !project || project.status !== 'active' || !canReadProject(db, project, actorId)) {
            return { ...base, broken: true, resolvedLabel: '已失效的里程碑' };
          }
          return { ...base, broken: false, resolvedLabel: ms.title, milestoneId: ms.id, projectId: ms.projectId };
        }
        if (!isDimensionFilterable(r.fieldId)) return { ...base, broken: true, resolvedLabel: '已失效的字段维度' };
        return { ...base, broken: false, resolvedLabel: r.title || dimensionLabel(r.fieldId) };
      });
      return { status: 200, body: { entries } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateNavigation = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) throw new ValidationError('expected_version_required');
      const record = updateNavigationEntryRecord(db, {
        workspaceId, id, actorId, expectedVersion: body.expectedVersion,
        title: body.title as string | undefined,
        sortOrder: body.sortOrder as number | undefined,
        defaultView: body.defaultView as string | undefined,
      });
      return { status: 200, body: { entry: baseEntryApi(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleDeleteNavigation = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      if (typeof plain.expectedVersion !== 'number' || !Number.isFinite(plain.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      deleteNavigationEntryRecord(db, { workspaceId, id, actorId, expectedVersion: plain.expectedVersion });
      return { status: 200, body: { ok: true, id } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetDimensionValues = (fieldId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (typeof fieldId !== 'string' || !fieldId || !isDimensionGroupable(fieldId)) {
        throw new ValidationError('dimension_not_groupable');
      }
      const executor = createTaskHandlers({
        db,
        scheme: DEFAULT_SCHEME,
        schemesByType: PRESET_SCHEMES_BY_TYPE,
        fields: POC_QUERY_FIELDS,
        searchColumns: POC_SEARCH_COLUMNS,
        actor: { actorId, workspaceId },
      });
      const result = executor.handleQuery({ groupBy: [fieldId] });
      if (result.status !== 200) return result;
      const body = result.body as { groups?: unknown[]; rowCount?: number };
      return { status: 200, body: { fieldId, groups: body.groups ?? [], rowCount: body.rowCount ?? 0 } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handlePin, handleListNavigation, handleUpdateNavigation, handleDeleteNavigation, handleGetDimensionValues };
}
