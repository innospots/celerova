import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import {
  PermissionDeniedError,
  ProjectNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'guest';
export type ProjectRole = 'admin' | 'editor' | 'viewer';
export type PrincipalKind = 'user' | 'bot' | 'system';
export type ProjectVisibility = 'public' | 'private';
export type ProjectStatus = 'active' | 'archived';

export interface ProjectRecord {
  id: string;
  workspaceId: string;
  name: string;
  ownerId: string | null;
  visibility: ProjectVisibility;
  productLine: string | null;
  status: ProjectStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
}

interface ProjectTableRow {
  id: string;
  workspace_id: string;
  name: string;
  owner_id: string | null;
  visibility: string;
  product_line: string | null;
  status: string;
  version: number;
  created_at: string;
  updated_at: string;
}

function toProjectRecord(row: ProjectTableRow): ProjectRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    ownerId: row.owner_id,
    visibility: row.visibility as ProjectVisibility,
    productLine: row.product_line,
    status: row.status as ProjectStatus,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function projectToApi(project: ProjectRecord): ProjectRecord {
  return { ...project };
}

export function upsertWorkspaceMember(
  db: Database.Database,
  input: {
    workspaceId?: string;
    principalId: string;
    kind?: PrincipalKind;
    name?: string;
    role: WorkspaceRole;
    now?: () => string;
  },
): void {
  const now = (input.now ?? (() => new Date().toISOString()))();
  const workspaceId = input.workspaceId ?? 'ws-default';
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(input.principalId, input.kind ?? 'user', input.name ?? input.principalId, 'active', now, now);
    db.prepare(
      'INSERT INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(workspace_id, principal_id) DO UPDATE SET role = excluded.role',
    ).run(workspaceId, input.principalId, input.role, now);
  })();
}

export function setPrincipalStatus(db: Database.Database, principalId: string, status: 'active' | 'disabled'): void {
  db.prepare('UPDATE principal SET status = ?, updated_at = ? WHERE id = ?')
    .run(status, new Date().toISOString(), principalId);
}

export function setProjectMember(
  db: Database.Database,
  input: { projectId: string; principalId: string; role: ProjectRole; now?: () => string },
): void {
  const now = (input.now ?? (() => new Date().toISOString()))();
  db.prepare(
    'INSERT INTO project_member (project_id, principal_id, role, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(project_id, principal_id) DO UPDATE SET role = excluded.role',
  ).run(input.projectId, input.principalId, input.role, now);
}

export function getPrincipalStatus(db: Database.Database, principalId: string): string | null {
  const row = db.prepare('SELECT status FROM principal WHERE id = ?').get(principalId) as { status: string } | undefined;
  return row?.status ?? null;
}

export function listWorkspaceMembers(
  db: Database.Database,
  workspaceId: string,
): Array<{ id: string; name: string; kind: string; role: WorkspaceRole }> {
  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.kind, m.role
       FROM membership m JOIN principal p ON p.id = m.principal_id
       WHERE m.workspace_id = ? AND p.status = 'active'
       ORDER BY p.id ASC`,
    )
    .all(workspaceId) as Array<{ id: string; name: string; kind: string; role: WorkspaceRole }>;
  return rows;
}

export function listProjectMembers(
  db: Database.Database,
  projectId: string,
): Array<{ id: string; name: string; kind: string; role: ProjectRole }> {
  return db
    .prepare(
      `SELECT p.id, p.name, p.kind, pm.role
       FROM project_member pm JOIN principal p ON p.id = pm.principal_id
       WHERE pm.project_id = ? AND p.status = 'active'
       ORDER BY pm.created_at ASC, p.id ASC`,
    )
    .all(projectId) as Array<{ id: string; name: string; kind: string; role: ProjectRole }>;
}

export function getWorkspaceRole(
  db: Database.Database,
  actorId: string,
  workspaceId: string,
): WorkspaceRole | null {
  const membership = db
    .prepare('SELECT role FROM membership WHERE workspace_id = ? AND principal_id = ?')
    .get(workspaceId, actorId) as { role: string } | undefined;
  if (!membership) return null;
  const principal = db.prepare('SELECT status FROM principal WHERE id = ?').get(actorId) as { status: string } | undefined;
  if (!principal || principal.status !== 'active') return null;
  return membership.role as WorkspaceRole;
}

export function getProjectRole(db: Database.Database, projectId: string, actorId: string): ProjectRole | null {
  const membership = db
    .prepare('SELECT m.role FROM project_member m WHERE m.project_id = ? AND m.principal_id = ?')
    .get(projectId, actorId) as { role: string } | undefined;
  if (!membership) return null;
  const principal = db.prepare('SELECT status FROM principal WHERE id = ?').get(actorId) as { status: string } | undefined;
  if (!principal || principal.status !== 'active') return null;
  return membership.role as ProjectRole;
}

export function getProjectById(db: Database.Database, projectId: string): ProjectRecord | null {
  const row = db.prepare('SELECT * FROM project WHERE id = ?').get(projectId) as ProjectTableRow | undefined;
  return row ? toProjectRecord(row) : null;
}

export function canReadProject(db: Database.Database, project: ProjectRecord, actorId: string): boolean {
  if (!getWorkspaceRole(db, actorId, project.workspaceId)) return false;
  if (project.visibility === 'public') return true;
  if (project.ownerId === actorId) return true;
  return getProjectRole(db, project.id, actorId) !== null;
}

export function canEditProjectTasks(db: Database.Database, project: ProjectRecord, actorId: string): boolean {
  if (project.status !== 'active' || !canReadProject(db, project, actorId)) return false;
  if (project.ownerId === actorId) return true;
  const role = getProjectRole(db, project.id, actorId);
  return role === 'admin' || role === 'editor';
}

export function canManageProject(db: Database.Database, project: ProjectRecord, actorId: string): boolean {
  if (!canReadProject(db, project, actorId)) return false;
  return project.ownerId === actorId || getProjectRole(db, project.id, actorId) === 'admin';
}

export function canCreateProjectInWorkspace(db: Database.Database, workspaceId: string, actorId: string): boolean {
  const role = getWorkspaceRole(db, actorId, workspaceId);
  return role === 'owner' || role === 'admin' || role === 'member';
}

export function buildVisibleProjectScope(
  workspaceId: string,
  actorId: string,
): { sql: string; params: unknown[] } {
  return {
    sql: `workspace_id = ? AND archived_at IS NULL AND project_id IN (SELECT id FROM project WHERE workspace_id = ? AND status = 'active' AND (visibility = 'public' OR owner_id = ? OR id IN (SELECT project_id FROM project_member WHERE principal_id = ?)))`,
    params: [workspaceId, workspaceId, actorId, actorId],
  };
}

export function listVisibleProjects(
  db: Database.Database,
  workspaceId: string,
  actorId: string,
  opts?: { includeArchived?: boolean },
): ProjectRecord[] {
  if (!getWorkspaceRole(db, actorId, workspaceId)) return [];
  const archiveClause = opts?.includeArchived ? '' : `AND status = 'active'`;
  const rows = db
    .prepare(
      `SELECT * FROM project WHERE workspace_id = ? AND (visibility = 'public' OR owner_id = ? OR id IN (SELECT project_id FROM project_member WHERE principal_id = ?)) ${archiveClause} ORDER BY created_at ASC, id ASC`,
    )
    .all(workspaceId, actorId, actorId) as ProjectTableRow[];
  return rows.map(toProjectRecord);
}

function assertActiveWorkspaceOwner(db: Database.Database, workspaceId: string, ownerId: string | null): void {
  if (ownerId === null) return;
  if (!getWorkspaceRole(db, ownerId, workspaceId)) throw new ValidationError('invalid_project_owner');
}

function writeAuditAndOutbox(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; resourceType: string; resourceId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, input.resourceType, input.resourceId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
}

export function createProjectRecord(
  db: Database.Database,
  input: {
    workspaceId: string;
    name: string;
    ownerId?: string | null;
    visibility?: ProjectVisibility;
    productLine?: string | null;
    actorId: string;
    now?: () => string;
  },
): ProjectRecord {
  return db.transaction(() => {
    if (!canCreateProjectInWorkspace(db, input.workspaceId, input.actorId)) {
      throw new PermissionDeniedError('project.create.forbidden');
    }
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name) throw new ValidationError('project_name_required');
    const visibility = input.visibility ?? 'private';
    if (visibility !== 'public' && visibility !== 'private') throw new ValidationError('invalid_project_visibility');
    const ownerId = input.ownerId === undefined ? input.actorId : input.ownerId;
    assertActiveWorkspaceOwner(db, input.workspaceId, ownerId);

    const now = (input.now ?? (() => new Date().toISOString()))();
    const id = `proj_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    db.prepare(
      'INSERT INTO project (id, workspace_id, name, owner_id, visibility, product_line, status, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
    ).run(id, input.workspaceId, name, ownerId, visibility, input.productLine ?? null, 'active', now, now);
    if (ownerId !== null) {
      setProjectMember(db, { projectId: id, principalId: ownerId, role: 'admin', now: () => now });
    }
    setProjectMember(db, { projectId: id, principalId: input.actorId, role: 'admin', now: () => now });
    writeAuditAndOutbox(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'project.created',
      resourceType: 'project', resourceId: id,
      payload: { projectId: id, name, visibility, ownerId }, now,
    });
    return getProjectById(db, id)!;
  })();
}

export function updateProjectRecord(
  db: Database.Database,
  input: {
    projectId: string;
    actorId: string;
    name?: string;
    visibility?: ProjectVisibility;
    productLine?: string | null;
    status?: ProjectStatus;
    expectedVersion?: number;
    now?: () => string;
  },
): ProjectRecord {
  return db.transaction(() => {
    const existing = getProjectById(db, input.projectId);
    if (!existing || !canReadProject(db, existing, input.actorId)) {
      throw new ProjectNotFoundError(input.projectId);
    }
    if (!canManageProject(db, existing, input.actorId)) {
      throw new PermissionDeniedError('project.update.forbidden');
    }
    if (input.expectedVersion !== undefined && input.expectedVersion !== existing.version) {
      throw new VersionConflictError(input.projectId);
    }
    const name = input.name === undefined ? existing.name : input.name.trim();
    if (!name) throw new ValidationError('project_name_required');
    const visibility = input.visibility ?? existing.visibility;
    if (visibility !== 'public' && visibility !== 'private') throw new ValidationError('invalid_project_visibility');
    const status = input.status ?? existing.status;
    if (status !== 'active' && status !== 'archived') throw new ValidationError('invalid_project_status');
    const now = (input.now ?? (() => new Date().toISOString()))();
    db.prepare(
      'UPDATE project SET name = ?, visibility = ?, product_line = ?, status = ?, version = version + 1, updated_at = ? WHERE id = ?',
    ).run(name, visibility, input.productLine === undefined ? existing.productLine : input.productLine, status, now, input.projectId);
    writeAuditAndOutbox(db, {
      workspaceId: existing.workspaceId, actorId: input.actorId, action: 'project.updated',
      resourceType: 'project', resourceId: input.projectId,
      payload: { projectId: input.projectId, before: { name: existing.name, status: existing.status, visibility: existing.visibility }, after: { name, status, visibility } }, now,
    });
    return getProjectById(db, input.projectId)!;
  })();
}
