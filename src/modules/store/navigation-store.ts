import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import { NavigationEntryNotFoundError, ValidationError, VersionConflictError } from './errors';

export type NavigationKind = 'savedQuery' | 'dimension' | 'milestone';

export interface NavigationEntryRecord {
  id: string;
  workspaceId: string;
  ownerId: string;
  kind: NavigationKind;
  refId: string;
  fieldId: string;
  title: string;
  sortOrder: number;
  defaultView: string;
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface NavigationRow {
  id: string;
  workspace_id: string;
  owner_id: string;
  kind: NavigationKind;
  ref_id: string;
  field_id: string;
  title: string;
  sort_order: number;
  default_view: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function rowToRecord(row: NavigationRow): NavigationEntryRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    ownerId: row.owner_id,
    kind: row.kind,
    refId: row.ref_id,
    fieldId: row.field_id,
    title: row.title,
    sortOrder: row.sort_order,
    defaultView: row.default_view,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function writeNavAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; entryId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'navigation_entry', input.entryId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, entryId: input.entryId }), input.now);
}

export function listNavigationEntriesForOwner(db: Database.Database, workspaceId: string, ownerId: string): NavigationEntryRecord[] {
  const rows = db.prepare('SELECT * FROM navigation_entry WHERE workspace_id = ? AND owner_id = ? ORDER BY sort_order ASC, created_at ASC, id ASC')
    .all(workspaceId, ownerId) as NavigationRow[];
  return rows.map(rowToRecord);
}

export function upsertNavigationPin(
  db: Database.Database,
  input: {
    workspaceId: string; actorId: string; kind: NavigationKind; refId: string; fieldId: string;
    title: string; defaultView?: string; sortOrder?: number;
  },
): { entry: NavigationEntryRecord; created: boolean } {
  return db.transaction(() => {
    const now = new Date().toISOString();
    const existing = db.prepare(
      'SELECT * FROM navigation_entry WHERE workspace_id = ? AND owner_id = ? AND kind = ? AND ref_id = ? AND field_id = ?',
    ).get(input.workspaceId, input.actorId, input.kind, input.refId, input.fieldId) as NavigationRow | undefined;

    if (existing) {
      db.prepare('UPDATE navigation_entry SET title = ?, default_view = ?, version = version + 1, updated_at = ? WHERE id = ?')
        .run(input.title, input.defaultView ?? existing.default_view, now, existing.id);
      writeNavAudit(db, {
        workspaceId: input.workspaceId, actorId: input.actorId, action: 'navigation.pinned', entryId: existing.id, now,
        payload: { kind: input.kind, refId: input.refId, fieldId: input.fieldId, updatedExisting: true },
      });
      return { entry: rowToRecord(db.prepare('SELECT * FROM navigation_entry WHERE id = ?').get(existing.id) as NavigationRow), created: false };
    }

    const maxRow = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM navigation_entry WHERE workspace_id = ? AND owner_id = ?')
      .get(input.workspaceId, input.actorId) as { m: number };
    const sortOrder = input.sortOrder ?? Number(maxRow.m) + 10;
    const id = `nav_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    db.prepare(
      `INSERT INTO navigation_entry (id, workspace_id, owner_id, kind, ref_id, field_id, title, sort_order, default_view, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, input.workspaceId, input.actorId, input.kind, input.refId, input.fieldId, input.title, sortOrder, input.defaultView ?? 'board', now, now);

    writeNavAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'navigation.pinned', entryId: id, now,
      payload: { kind: input.kind, refId: input.refId, fieldId: input.fieldId, sortOrder },
    });
    return { entry: rowToRecord(db.prepare('SELECT * FROM navigation_entry WHERE id = ?').get(id) as NavigationRow), created: true };
  })();
}

function loadOwnedEntry(db: Database.Database, workspaceId: string, id: string, actorId: string): NavigationRow {
  const row = db.prepare('SELECT * FROM navigation_entry WHERE id = ?').get(id) as NavigationRow | undefined;
  if (!row || row.workspace_id !== workspaceId || row.owner_id !== actorId) throw new NavigationEntryNotFoundError(id);
  return row;
}

export function updateNavigationEntryRecord(
  db: Database.Database,
  input: { workspaceId: string; id: string; actorId: string; expectedVersion: number; title?: string; sortOrder?: number; defaultView?: string },
): NavigationEntryRecord {
  return db.transaction(() => {
    const row = loadOwnedEntry(db, input.workspaceId, input.id, input.actorId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.id);
    if (input.title !== undefined && !String(input.title).trim()) throw new ValidationError('invalid_navigation_title');
    if (input.sortOrder !== undefined && (typeof input.sortOrder !== 'number' || !Number.isFinite(input.sortOrder))) {
      throw new ValidationError('invalid_sort_order');
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE navigation_entry SET title = ?, sort_order = ?, default_view = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
      .run(
        input.title !== undefined ? String(input.title).trim() : row.title,
        input.sortOrder ?? row.sort_order,
        input.defaultView ?? row.default_view,
        now, row.id, input.expectedVersion,
      );
    writeNavAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'navigation.updated', entryId: row.id, now,
      payload: { title: input.title, sortOrder: input.sortOrder, defaultView: input.defaultView },
    });
    return rowToRecord(db.prepare('SELECT * FROM navigation_entry WHERE id = ?').get(row.id) as NavigationRow);
  })();
}

export function deleteNavigationEntryRecord(
  db: Database.Database,
  input: { workspaceId: string; id: string; actorId: string; expectedVersion: number },
): void {
  return db.transaction(() => {
    const row = loadOwnedEntry(db, input.workspaceId, input.id, input.actorId);
    if (row.version !== input.expectedVersion) throw new VersionConflictError(input.id);
    db.prepare('DELETE FROM navigation_entry WHERE id = ?').run(row.id);
    writeNavAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'navigation.unpinned', entryId: row.id,
      payload: { kind: row.kind, refId: row.ref_id, fieldId: row.field_id },
      now: new Date().toISOString(),
    });
  })();
}
