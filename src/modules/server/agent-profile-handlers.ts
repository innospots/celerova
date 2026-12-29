import { ValidationError } from '../store/errors';
import { createAgentProfile, getAgentProfileById, listAgentProfiles, updateAgentProfile } from '../store/agent-profile-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createAgentProfileHandlers(deps: {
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

  const handleListProfiles = (): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: { profiles: listAgentProfiles(db, { workspaceId }) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateProfile = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const profile = createAgentProfile(db, {
        workspaceId,
        actorId,
        principalId: body.principalId as string | undefined,
        name: body.name as string | undefined,
        displayName: body.displayName as string | undefined,
        adapter: body.adapter as string | undefined,
        skills: body.skills,
        controlCaps: body.controlCaps,
        claimMode: body.claimMode as string | undefined,
        maxAttempts: body.maxAttempts as number | undefined,
        enabled: body.enabled as boolean | undefined,
        configRef: body.configRef as string | null | undefined,
        projectIds: body.projectIds as string[] | undefined,
      });
      return { status: 201, body: { profile } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetProfile = (id: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const profile = getAgentProfileById(db, id);
      if (!profile || profile.workspaceId !== workspaceId) {
        return { status: 404, body: { error: 'not_found' } };
      }
      return { status: 200, body: { profile } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateProfile = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      const profile = updateAgentProfile(db, {
        workspaceId,
        profileId: id,
        actorId,
        expectedVersion: body.expectedVersion,
        name: body.name as string | undefined,
        displayName: body.displayName as string | undefined,
        adapter: body.adapter as string | undefined,
        skills: body.skills,
        controlCaps: body.controlCaps,
        claimMode: body.claimMode as string | undefined,
        maxAttempts: body.maxAttempts as number | undefined,
        enabled: body.enabled as boolean | undefined,
        configRef: body.configRef as string | null | undefined,
      });
      return { status: 200, body: { profile } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListProfiles, handleCreateProfile, handleGetProfile, handleUpdateProfile };
}
