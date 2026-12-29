import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import { BOT_TOKEN_SCOPES, type BotTokenAuthContext } from '../store/bot-token-store';
import { deriveAllowedActions } from '../store/run-store';
import type { TaskDatabase } from '../store/sqlite-store';
import type { HandlerResult } from './task-handlers';

export function createCapabilitiesHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const handleGetCapabilities = (opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    let caller: Record<string, unknown>;
    if (opts?.botAuth) {
      const botAuth = opts.botAuth;
      if (getPrincipalStatus(db, botAuth.principalId) !== 'active') {
        return { status: 401, body: { error: 'unauthenticated' } };
      }
      caller = {
        kind: 'bot',
        principalId: botAuth.principalId,
        tokenId: botAuth.tokenId,
        scopes: botAuth.scopes,
        allowedActions: deriveAllowedActions(botAuth.scopes),
      };
    } else {
      if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
      const role = getWorkspaceRole(db, actorId, workspaceId);
      if (!role) return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
      caller = { kind: 'user', principalId: actorId, workspaceRole: role, scopes: [], allowedActions: deriveAllowedActions(undefined) };
    }

    return {
      status: 200,
      body: {
        apiVersion: 'v1',
        platform: 'celerova',
        features: {
          tasks: true,
          customFields: true,
          labels: true,
          savedQueries: true,
          navigation: true,
          comments: true,
          notifications: true,
          milestones: true,
          reviews: true,
          relations: true,
          agentRuns: true,
          botTokens: true,
          claimNext: true,
        },
        agentRun: {
          statuses: ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused', 'succeeded', 'failed', 'canceled', 'lost'],
          activeStatuses: ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'],
          controlActions: ['pause', 'resume', 'cancel', 'retry', 'takeover'],
          claimModes: ['manual', 'auto_assign'],
          botScopes: [...BOT_TOKEN_SCOPES],
          lease: { defaultTtlSeconds: 60, minTtlSeconds: 5, maxTtlSeconds: 600, expiredStatus: 'lost' },
          adapters: [{ id: 'external-pull', capabilities: { pull: true, control: ['pause', 'resume', 'cancel'] } }],
        },
        caller,
      },
    };
  };

  return { handleGetCapabilities };
}
