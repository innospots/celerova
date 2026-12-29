import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import { compileQuerySpec, type FilterAstNode, type QuerySortItem } from '@celerova/task-core';
import {
  PermissionDeniedError,
  SavedQueryNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import { buildCustomQueryFieldPolicies } from './field-store';
import { getWorkspaceRole } from './organization-store';
import { POC_QUERY_FIELDS } from '../server/query-fields';
import { extractLabelFilter } from '../server/label-query';

export type SavedQueryShare = 'personal' | 'team';
export type SavedQueryDefaultView = 'board' | 'list' | 'table';

export interface SavedQueryRecord {
  id: string;
  workspaceId: string;
  name: string;
  icon: string | null;
  ownerId: string;
  share: SavedQueryShare;
  projectIds: string[];
  filter: FilterAstNode | null;
  sort: QuerySortItem[];
  groupBy: string[];
  defaultView: SavedQueryDefaultView;
  layout: Record<string, unknown>;
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface SavedQueryRow {
  id: string;
  workspace_id: string;
  name: string;
  icon: string | null;
  owner_id: string;
  share: SavedQueryShare;
  project_ids_json: string;
  filter_json: string | null;
  sort_json: string;
  group_by_json: string;
  default_view: SavedQueryDefaultView;
  layout_json: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SavedQueryHealth {
  valid: boolean;
  issues: string[];
}

const LABEL_OPS = new Set(['eq', 'contains', 'ne', 'in', 'notIn', 'empty', 'notEmpty']);

function rowToRecord(row: SavedQueryRow): SavedQueryRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    icon: row.icon,
    ownerId: row.owner_id,
    share: row.share,
    projectIds: JSON.parse(row.project_ids_json || '[]') as string[],
    filter: row.filter_json ? (JSON.parse(row.filter_json) as FilterAstNode) : null,
    sort: JSON.parse(row.sort_json || '[]') as QuerySortItem[],
    groupBy: JSON.parse(row.group_by_json || '[]') as string[],
    defaultView: row.default_view,
    layout: JSON.parse(row.layout_json || '{}') as Record<string, unknown>,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function policiesFor(db: Database.Database, workspaceId: string) {
  return [...POC_QUERY_FIELDS, ...buildCustomQueryFieldPolicies(db, workspaceId)];
}

function normalizeInputParts(input: {
  name?: unknown; share?: unknown; defaultView?: unknown; projectIds?: unknown; sort?: unknown; groupBy?: unknown; icon?: unknown; layout?: unknown;
}): {
  name?: string; share: SavedQueryShare; defaultView: SavedQueryDefaultView;
  projectIds: string[]; sort: QuerySortItem[]; groupBy: string[]; icon: string | null; layout?: Record<string, unknown>;
} {
  const share = (input.share ?? 'personal') as SavedQueryShare;
  if (share !== 'personal' && share !== 'team') throw new ValidationError('invalid_share');
  const defaultView = (input.defaultView ?? 'board') as SavedQueryDefaultView;
  if (!['board', 'list', 'table'].includes(defaultView)) throw new ValidationError('invalid_default_view');
  if (input.projectIds !== undefined && (!Array.isArray(input.projectIds) || !input.projectIds.every((p) => typeof p === 'string' && p.trim()))) {
    throw new ValidationError('invalid_project_ids');
  }
  if (input.sort !== undefined) {
    if (!Array.isArray(input.sort) || !input.sort.every((s) => s && typeof s === 'object' && typeof (s as { fieldId?: unknown }).fieldId === 'string' && ((s as { direction?: unknown }).direction === 'asc' || (s as { direction?: unknown }).direction === 'desc'))) {
      throw new ValidationError('invalid_sort');
    }
  }
  if (input.groupBy !== undefined && (!Array.isArray(input.groupBy) || !input.groupBy.every((g) => typeof g === 'string'))) {
    throw new ValidationError('invalid_group_by');
  }
  let name: string | undefined;
  if (input.name !== undefined) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 80) throw new ValidationError('invalid_name');
    name = input.name.trim();
  }
  return {
    ...(name !== undefined ? { name } : {}),
    share, defaultView,
    projectIds: (input.projectIds as string[] | undefined)?.map((p) => p.trim()) ?? [],
    sort: (input.sort as QuerySortItem[] | undefined) ?? [],
    groupBy: (input.groupBy as string[] | undefined) ?? [],
    icon: input.icon === undefined || input.icon === null ? null : String(input.icon),
    ...(input.layout !== undefined ? { layout: input.layout as Record<string, unknown> } : {}),
  };
}

function validateFilterSortGroup(db: Database.Database, workspaceId: string, filter: FilterAstNode | null, sort: QuerySortItem[], groupBy: string[], actorId: string): void {
  if (groupBy.includes('labelIds') && groupBy.length !== 1) throw new ValidationError('group_by_label_only');
  try {
    const labelOut = { sqlParts: [] as string[], params: [] as unknown[] };
    const restFilter = filter ? extractLabelFilter(filter, labelOut) : undefined;
    compileQuerySpec(
      {
        ...(filter !== undefined ? { filter: restFilter } : {}),
        sort,
        ...(groupBy.length > 0 ? { groupBy } : {}),
        limit: 10,
      },
      policiesFor(db, workspaceId),
      { actorId, permissions: new Set(['task.read']), timeZone: 'Asia/Shanghai' },
    );
  } catch (err) {
    throw new ValidationError(`invalid_saved_query:${err instanceof Error ? err.message : 'invalid'}`);
  }
}

function writeSavedQueryAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; queryId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'saved_query', input.queryId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, queryId: input.queryId }), input.now);
}

export function createSavedQuery(
  db: Database.Database,
  input: {
    workspaceId: string; actorId: string; name: string; icon?: string | null; share?: SavedQueryShare;
    projectIds?: string[]; filter?: FilterAstNode | null; sort?: QuerySortItem[]; groupBy?: string[];
    defaultView?: SavedQueryDefaultView; layout?: Record<string, unknown>;
  },
): SavedQueryRecord {
  return db.transaction(() => {
    if (!getWorkspaceRole(db, input.actorId, input.workspaceId)) throw new PermissionDeniedError('saved_query.create.forbidden');
    const norm = normalizeInputParts(input);
    const filter = input.filter === undefined ? null : input.filter;
    validateFilterSortGroup(db, input.workspaceId, filter, norm.sort, norm.groupBy, input.actorId);

    const dup = db.prepare('SELECT id FROM saved_query WHERE workspace_id = ? AND owner_id = ? AND name = ?')
      .get(input.workspaceId, input.actorId, norm.name!);
    if (dup) throw new ValidationError('saved_query_already_exists');

    const now = new Date().toISOString();
    const id = `sq_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    try {
      db.prepare(
        `INSERT INTO saved_query (id, workspace_id, name, icon, owner_id, share, project_ids_json, filter_json, sort_json, group_by_json, default_view, layout_json, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).run(
        id, input.workspaceId, norm.name!, norm.icon, input.actorId, norm.share, JSON.stringify(norm.projectIds),
        filter ? JSON.stringify(filter) : null, JSON.stringify(norm.sort), JSON.stringify(norm.groupBy), norm.defaultView,
        JSON.stringify(norm.layout ?? {}), now, now,
      );
    } catch (err) {
      if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) throw new ValidationError('saved_query_already_exists');
      throw err;
    }
    writeSavedQueryAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'saved_query.created', queryId: id, now,
      payload: { name: norm.name!, share: norm.share },
    });
    return rowToRecord(db.prepare('SELECT * FROM saved_query WHERE id = ?').get(id) as SavedQueryRow);
  })();
}

function loadForEdit(db: Database.Database, workspaceId: string, id: string, actorId: string): SavedQueryRow {
  const row = db.prepare('SELECT * FROM saved_query WHERE id = ?').get(id) as SavedQueryRow | undefined;
  if (!row || row.workspace_id !== workspaceId || !getWorkspaceRole(db, actorId, workspaceId)) {
    throw new SavedQueryNotFoundError(id);
  }
  if (row.owner_id !== actorId && row.share !== 'team') throw new SavedQueryNotFoundError(id);
  if (row.owner_id !== actorId) throw new PermissionDeniedError('saved_query.update.forbidden');
  return row;
}

export function updateSavedQuery(
  db: Database.Database,
  input: {
    workspaceId: string; id: string; actorId: string; expectedVersion: number;
    name?: string; icon?: string | null; share?: SavedQueryShare; projectIds?: string[];
    filter?: FilterAstNode | null; sort?: QuerySortItem[]; groupBy?: string[]; defaultView?: SavedQueryDefaultView; layout?: Record<string, unknown>;
  },
): SavedQueryRecord {
  return db.transaction(() => {
    const row = loadForEdit(db, input.workspaceId, input.id, input.actorId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.id);
    const prev = rowToRecord(row);
    const norm = normalizeInputParts({
      name: input.name !== undefined ? input.name : prev.name,
      share: input.share !== undefined ? input.share : prev.share,
      defaultView: input.defaultView !== undefined ? input.defaultView : prev.defaultView,
      projectIds: input.projectIds !== undefined ? input.projectIds : prev.projectIds,
      sort: input.sort !== undefined ? input.sort : prev.sort,
      groupBy: input.groupBy !== undefined ? input.groupBy : prev.groupBy,
      icon: input.icon !== undefined ? input.icon : prev.icon,
      ...(input.layout !== undefined ? { layout: input.layout } : {}),
    });
    const nextFilter = input.filter !== undefined ? input.filter : prev.filter;
    validateFilterSortGroup(db, input.workspaceId, nextFilter, norm.sort, norm.groupBy, input.actorId);

    if (norm.name !== prev.name) {
      const dup = db.prepare('SELECT id FROM saved_query WHERE workspace_id = ? AND owner_id = ? AND name = ? AND id != ?')
        .get(input.workspaceId, input.actorId, norm.name!, row.id);
      if (dup) throw new ValidationError('saved_query_already_exists');
    }

    const now = new Date().toISOString();
    const updated = db.prepare(
      `UPDATE saved_query SET name = ?, icon = ?, share = ?, project_ids_json = ?, filter_json = ?, sort_json = ?, group_by_json = ?, default_view = ?, layout_json = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
    ).run(
      norm.name!, norm.icon, norm.share, JSON.stringify(norm.projectIds), nextFilter ? JSON.stringify(nextFilter) : null,
      JSON.stringify(norm.sort), JSON.stringify(norm.groupBy), norm.defaultView, JSON.stringify(norm.layout ?? prev.layout), now, row.id, input.expectedVersion,
    );
    if (updated.changes !== 1) throw new VersionConflictError(input.id);

    writeSavedQueryAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'saved_query.updated', queryId: row.id, now,
      payload: { before: { name: prev.name, share: prev.share }, after: { name: norm.name, share: norm.share } },
    });
    return rowToRecord(db.prepare('SELECT * FROM saved_query WHERE id = ?').get(row.id) as SavedQueryRow);
  })();
}

export function deleteSavedQuery(
  db: Database.Database,
  input: { workspaceId: string; id: string; actorId: string; expectedVersion: number },
): void {
  return db.transaction(() => {
    const row = loadForEdit(db, input.workspaceId, input.id, input.actorId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.id);
    const now = new Date().toISOString();
    db.prepare('DELETE FROM saved_query WHERE id = ?').run(row.id);
    db.prepare("DELETE FROM navigation_entry WHERE workspace_id = ? AND owner_id = ? AND kind = 'savedQuery' AND ref_id = ?")
      .run(input.workspaceId, input.actorId, row.id);
    writeSavedQueryAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'saved_query.deleted', queryId: row.id, now,
      payload: { name: row.name },
    });
  })();
}

export function getVisibleSavedQuery(
  db: Database.Database,
  workspaceId: string,
  id: string,
  actorId: string,
): SavedQueryRecord | null {
  if (!getWorkspaceRole(db, actorId, workspaceId)) return null;
  const row = db.prepare('SELECT * FROM saved_query WHERE workspace_id = ? AND id = ?').get(workspaceId, id) as SavedQueryRow | undefined;
  if (!row) return null;
  if (row.owner_id !== actorId && row.share !== 'team') return null;
  return rowToRecord(row);
}

export function listSavedQueries(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; scope?: 'all' | 'mine' | 'team' },
): SavedQueryRecord[] {
  if (!getWorkspaceRole(db, input.actorId, input.workspaceId)) return [];
  const scope = input.scope ?? 'all';
  let where = 'workspace_id = ? AND (owner_id = ? OR share = \'team\')';
  const params: unknown[] = [input.workspaceId, input.actorId];
  if (scope === 'mine') {
    where = 'workspace_id = ? AND owner_id = ?';
  } else if (scope === 'team') {
    where = "workspace_id = ? AND share = 'team'";
    params.pop();
  }
  const rows = db.prepare(`SELECT * FROM saved_query WHERE ${where} ORDER BY created_at ASC, id ASC`).all(...params) as SavedQueryRow[];
  return rows.map(rowToRecord);
}

export function evaluateSavedQueryHealth(db: Database.Database, record: SavedQueryRecord): SavedQueryHealth {
  const policies = policiesFor(db, record.workspaceId);
  const issues: string[] = [];
  const enumFieldIds = new Set(
    (db.prepare("SELECT id FROM field_def WHERE workspace_id = ? AND value_type = 'enum'").all(record.workspaceId) as Array<{ id: string }>).map((r) => r.id),
  );
  const activeOptionCache = new Map<string, Set<string>>();
  const activeOptionsFor = (fieldId: string): Set<string> => {
    const cached = activeOptionCache.get(fieldId);
    if (cached) return cached;
    const rows = db.prepare('SELECT value FROM field_option WHERE field_id = ? AND active = 1').all(fieldId) as Array<{ value: string }>;
    const set = new Set(rows.map((r) => r.value));
    activeOptionCache.set(fieldId, set);
    return set;
  };

  const walk = (node: unknown) => {
    if (!node || typeof node !== 'object') {
      issues.push('malformed-ast');
      return;
    }
    const n = node as Record<string, unknown>;
    if (n.kind === 'cond') {
      const fieldId = String(n.fieldId ?? '');
      const op = String(n.op ?? '');
      if (fieldId === 'labelIds') {
        if (!LABEL_OPS.has(op)) {
          issues.push(`unsupported-operator:labelIds:${op}`);
        } else {
          const vals = Array.isArray(n.value) ? n.value : (typeof n.value === 'string' && n.value ? [n.value] : []);
          for (const v of vals) {
            const l = db.prepare('SELECT lifecycle FROM label WHERE workspace_id = ? AND id = ?').get(record.workspaceId, String(v)) as { lifecycle: string } | undefined;
            if (!l) issues.push(`unknown-label:${String(v)}`);
            else if (l.lifecycle !== 'active') issues.push(`archived-label:${String(v)}`);
          }
        }
        return;
      }
      const policy = policies.find((p) => p.fieldId === fieldId);
      if (!policy) issues.push(`unknown-field:${fieldId}`);
      else {
        if (!policy.contexts.includes('filter')) issues.push(`filter-not-allowed:${fieldId}`);
        if (!policy.operators.includes(op)) issues.push(`unsupported-operator:${fieldId}:${op}`);
      }
      if (enumFieldIds.has(fieldId) && ['eq', 'ne', 'in', 'notIn'].includes(op)) {
        const vals = Array.isArray(n.value) ? n.value : (typeof n.value === 'string' && n.value ? [n.value] : []);
        const active = activeOptionsFor(fieldId);
        for (const v of vals) {
          if (!active.has(String(v))) issues.push(`inactive-option:${fieldId}:${String(v)}`);
        }
      }
      return;
    }
    if (n.kind === 'group') {
      if (!Array.isArray(n.children)) issues.push('malformed-ast');
      else n.children.forEach(walk);
    } else {
      issues.push('malformed-ast');
    }
  };
  if (record.filter !== null) walk(record.filter);

  for (const s of record.sort) {
    const p = policies.find((x) => x.fieldId === s.fieldId);
    if (!p || !p.contexts.includes('sort')) issues.push(`sort-invalid:${s.fieldId}`);
  }
  for (const g of record.groupBy) {
    if (g === 'labelIds') continue;
    const p = policies.find((x) => x.fieldId === g);
    if (!p || !p.contexts.includes('group')) issues.push(`group-invalid:${g}`);
  }
  for (const pid of record.projectIds) {
    const proj = db.prepare('SELECT status FROM project WHERE id = ? AND workspace_id = ?').get(pid, record.workspaceId) as { status: string } | undefined;
    if (!proj || proj.status !== 'active') issues.push(`project-inactive:${pid}`);
  }

  return { valid: issues.length === 0, issues: [...new Set(issues)] };
}

export function serializeSavedQuery(
  db: Database.Database,
  record: SavedQueryRecord,
  actorId: string,
): Record<string, unknown> {
  const health = evaluateSavedQueryHealth(db, record);
  return {
    id: record.id,
    queryId: record.id,
    name: record.name,
    icon: record.icon,
    ownerId: record.ownerId,
    share: record.share,
    projectIds: record.projectIds,
    filter: record.filter,
    sort: record.sort,
    groupBy: record.groupBy,
    defaultView: record.defaultView,
    viewType: record.defaultView,
    layout: record.layout,
    version: record.version,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    health,
    canEdit: record.ownerId === actorId,
    scope: { workspaceId: record.workspaceId, projectIds: record.projectIds },
  };
}

