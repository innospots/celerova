import { randomUUID } from 'node:crypto';

import { PermissionDeniedError, ProjectNotFoundError, ValidationError } from '../store/errors';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import {
  canManageProject,
  canReadProject,
  createProjectRecord,
  getPrincipalStatus,
  getProjectById,
  getWorkspaceRole,
  listProjectMembers,
  listVisibleProjects,
  projectToApi,
  setProjectMember,
  updateProjectRecord,
  type ProjectRole,
  type ProjectVisibility,
} from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createProjectHandlers(deps: {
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

  const handleListProjects = (opts?: { includeArchived?: boolean }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const projects = listVisibleProjects(db, workspaceId, actorId, opts).map(projectToApi);
    return { status: 200, body: { projects } };
  };

  const handleCreateProject = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const project = createProjectRecord(db, {
        workspaceId,
        name: typeof body.name === 'string' ? body.name : '',
        ownerId: body.ownerId as string | null | undefined,
        visibility: body.visibility as ProjectVisibility | undefined,
        productLine: (body.productLine as string | null | undefined) ?? null,
        actorId,
      });
      return { status: 201, body: { project: projectToApi(project) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetProject = (projectId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const project = getProjectById(db, projectId);
    if (!project || project.workspaceId !== workspaceId || !canReadProject(db, project, actorId)) {
      return { status: 404, body: { error: 'not_found' } };
    }
    return { status: 200, body: { project: projectToApi(project) } };
  };

  const handleListProjectMembers = (projectId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const project = getProjectById(db, projectId);
    if (!project || project.workspaceId !== workspaceId || !canReadProject(db, project, actorId)) {
      return { status: 404, body: { error: 'not_found' } };
    }
    return { status: 200, body: { members: listProjectMembers(db, projectId) } };
  };

  const handleUpdateProject = (projectId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (body.expectedVersion !== undefined && (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion))) {
        throw new ValidationError('invalid_expected_version');
      }
      const project = updateProjectRecord(db, {
        projectId,
        actorId,
        name: body.name as string | undefined,
        visibility: body.visibility as ProjectVisibility | undefined,
        productLine: body.productLine as string | null | undefined,
        status: body.status as 'active' | 'archived' | undefined,
        expectedVersion: body.expectedVersion as number | undefined,
      });
      if (project.workspaceId !== workspaceId) throw new ProjectNotFoundError(projectId);
      return { status: 200, body: { project: projectToApi(project) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleAddProjectMember = (projectId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const project = getProjectById(db, projectId);
      if (!project || project.workspaceId !== workspaceId || !canReadProject(db, project, actorId)) {
        throw new ProjectNotFoundError(projectId);
      }
      if (!canManageProject(db, project, actorId)) throw new PermissionDeniedError('project.members.forbidden');
      const principalId = body.principalId;
      const role = body.role;
      if (typeof principalId !== 'string' || !principalId || (role !== 'admin' && role !== 'editor' && role !== 'viewer')) {
        throw new ValidationError('invalid_project_member');
      }
      if (!getWorkspaceRole(db, principalId, project.workspaceId)) throw new ValidationError('project_member_not_in_workspace');

      const now = new Date().toISOString();
      db.transaction(() => {
        setProjectMember(db, { projectId, principalId, role: role as ProjectRole, now: () => now });
        db.prepare('INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(randomUUID(), project.workspaceId, actorId, 'user', 'project.member.changed', 'project', projectId, JSON.stringify({ principalId, role }), now);
        db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
          .run(randomUUID(), 'project.member.changed', JSON.stringify({ projectId, principalId, role, actorId }), now);
      })();

      return { status: 200, body: { ok: true, projectId, principalId, role } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListProjects, handleCreateProject, handleGetProject, handleUpdateProject, handleAddProjectMember, handleListProjectMembers };
}
