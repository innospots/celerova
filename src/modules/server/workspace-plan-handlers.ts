import { ValidationError } from '../store/errors';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import { generateWorkspacePlanPreview } from '../store/workspace-plan-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createWorkspacePlanHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const handlePlanPreview = (body: unknown): HandlerResult => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_message');
      const result = generateWorkspacePlanPreview(db, {
        workspaceId,
        actorId,
        message: typeof body.message === 'string' ? body.message : '',
        projectId: body.projectId === null || body.projectId === undefined ? null : String(body.projectId),
      });
      return { status: 200, body: result };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handlePlanPreview };
}
