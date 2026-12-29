import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole, listWorkspaceMembers } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import type { HandlerResult } from './task-handlers';

export function createMemberHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const handleListMembers = (): HandlerResult => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return { status: 200, body: { members: listWorkspaceMembers(db, workspaceId) } };
  };

  return { handleListMembers };
}
