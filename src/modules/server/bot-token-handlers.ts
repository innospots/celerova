import { AgentProfileNotFoundError, PermissionDeniedError, ValidationError } from '../store/errors';
import { getAgentProfileRow } from '../store/agent-profile-store';
import { issueBotToken, listBotTokens, revokeBotToken } from '../store/bot-token-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createBotTokenHandlers(deps: {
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

  const handleListTokens = (profileId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const role = getWorkspaceRole(db, actorId, workspaceId);
      if (role !== 'owner' && role !== 'admin') throw new PermissionDeniedError('workspace_admin_required');
      const profile = getAgentProfileRow(db, profileId);
      if (!profile || profile.workspace_id !== workspaceId) throw new AgentProfileNotFoundError(profileId);
      return { status: 200, body: { tokens: listBotTokens(db, { workspaceId, profileId }) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleIssueToken = (profileId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      const result = issueBotToken(db, {
        workspaceId, actorId, profileId,
        name: plain.name as string | undefined,
        scopes: plain.scopes as string[] | undefined,
        ttlDays: plain.ttlDays as number | undefined,
      });
      return { status: 201, body: result };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleRevokeToken = (tokenId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const token = revokeBotToken(db, { workspaceId, tokenId, actorId });
      return { status: 200, body: { token } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListTokens, handleIssueToken, handleRevokeToken };
}
