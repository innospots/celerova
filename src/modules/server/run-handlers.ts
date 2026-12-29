import { RunNotFoundError, ValidationError } from '../store/errors';
import { artifactToApi, reviewToApi } from '../store/review-store';
import { getLabelIdsForTask } from '../store/label-store';
import { BOT_TOKEN_SCOPES, type BotTokenAuthContext } from '../store/bot-token-store';
import { getRunExecutionContext } from '../store/bot-context-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import {
  appendRunEvents,
  claimRun,
  claimNextRun,
  controlRun,
  createRun,
  getRunDetail,
  getRunRow,
  getAgentWorkload,
  heartbeatRun,
  listTaskRuns,
  reportRunStatus,
  type RunEventInput,
  type AgentWorkloadView,
  runToApi,
  deriveAllowedActions,
} from '../store/run-store';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from './presets';
import { toApiRow, toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createRunHandlers(deps: {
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

  const assertBotAccess = (runId: string, requiredScope: string, botAuth?: BotTokenAuthContext): HandlerResult | null => {
    if (!botAuth) return null;
    if (!botAuth.scopes.includes(requiredScope)) {
      return { status: 403, body: { error: 'forbidden', reason: 'token_scope_missing', scope: requiredScope } };
    }
    const row = getRunRow(db, runId);
    if (!row) throw new RunNotFoundError(runId);
    if (row.bot_principal_id !== botAuth.principalId) {
      return { status: 403, body: { error: 'forbidden', reason: 'token_principal_mismatch' } };
    }
    if (row.workspace_id !== botAuth.workspaceId) {
      return { status: 403, body: { error: 'forbidden', reason: 'token_workspace_mismatch' } };
    }
    return null;
  };

  const effectiveAuth = (botAuth?: BotTokenAuthContext) => botAuth
    ? { unauth: (getPrincipalStatus(db, botAuth.principalId) === 'active' && getWorkspaceRole(db, botAuth.principalId, botAuth.workspaceId)) ? null : { status: 401, body: { error: 'unauthenticated' } } as HandlerResult, uid: botAuth.principalId }
    : { unauth: authError(), uid: actorId };

  const requireLeaseToken = (body: unknown): { plain: Record<string, unknown>; leaseToken: string } => {
    if (!isPlainObject(body)) throw new ValidationError('invalid_body');
    if (typeof body.leaseToken !== 'string' || !body.leaseToken) throw new ValidationError('lease_token_required');
    return { plain: body, leaseToken: body.leaseToken };
  };

  const handleListTaskRuns = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: listTaskRuns(db, { taskId, actorId }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateRun = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body) || typeof body.profileId !== 'string' || !body.profileId) {
        throw new ValidationError('invalid_agent_profile');
      }
      const run = createRun(db, { taskId, actorId, profileId: body.profileId, workspaceId });
      return { status: 201, body: { run } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetRun = (runId: string, opts?: { attempt?: number }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: getRunDetail(db, { runId, actorId, attempt: opts?.attempt }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleClaimRun = (runId: string, body: unknown, opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    try {
      const { unauth, uid } = effectiveAuth(opts?.botAuth);
      if (unauth) return unauth;
      const denied = assertBotAccess(runId, 'run.claim', opts?.botAuth);
      if (denied) return denied;
      const plain = isPlainObject(body) ? body : {};
      const result = claimRun(db, {
        runId,
        actorId: uid,
        botPrincipalId: opts?.botAuth ? opts.botAuth.principalId : plain.botPrincipalId as string | undefined,
        leaseTtlSeconds: plain.leaseTtlSeconds as number | undefined,
      });
      return { status: 200, body: { ok: true, run: result.run, leaseToken: result.leaseToken } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleHeartbeatRun = (runId: string, body: unknown, opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    try {
      const { unauth, uid } = effectiveAuth(opts?.botAuth);
      if (unauth) return unauth;
      const denied = assertBotAccess(runId, 'run.heartbeat', opts?.botAuth);
      if (denied) return denied;
      const { plain, leaseToken } = requireLeaseToken(body);
      const result = heartbeatRun(db, {
        runId,
        actorId: uid,
        leaseToken,
        progress: plain.progress as number | undefined,
        step: plain.step as string | undefined,
        extendLeaseSeconds: plain.extendLeaseSeconds as number | undefined,
      });
      if (result.outcome === 'expired') {
        return { status: 422, body: { error: 'guard_rejected', reason: 'lease_expired', run: result.run } };
      }
      if (result.outcome === 'stale') {
        return { status: 200, body: { ok: false, stale: true, run: result.run } };
      }
      return { status: 200, body: { ok: true, stale: false, run: result.run } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleAppendEvents = (runId: string, body: unknown, opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    try {
      const { unauth, uid } = effectiveAuth(opts?.botAuth);
      if (unauth) return unauth;
      const denied = assertBotAccess(runId, 'run.events', opts?.botAuth);
      if (denied) return denied;
      const { plain, leaseToken } = requireLeaseToken(body);
      let events: RunEventInput[];
      if (Array.isArray(plain.events)) {
        events = plain.events as RunEventInput[];
      } else if (typeof plain.type === 'string') {
        events = [{
          type: plain.type,
          level: plain.level as string | undefined,
          message: plain.message as string | undefined,
          eventId: plain.eventId as string | undefined,
          payload: plain.payload as Record<string, unknown> | undefined,
        }];
      } else {
        throw new ValidationError('invalid_events');
      }
      const result = appendRunEvents(db, { runId, actorId: uid, leaseToken, events });
      return {
        status: 200,
        body: { ok: !result.stale, stale: result.stale, inserted: result.inserted, duplicates: result.duplicates, run: result.run },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleReportRun = (runId: string, body: unknown, opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    try {
      const { unauth, uid } = effectiveAuth(opts?.botAuth);
      if (unauth) return unauth;
      const denied = assertBotAccess(runId, 'run.report', opts?.botAuth);
      if (denied) return denied;
      const { plain, leaseToken } = requireLeaseToken(body);
      if (typeof plain.status !== 'string') throw new ValidationError('invalid_report_status');
      const result = reportRunStatus(db, {
        runId,
        actorId: uid,
        leaseToken,
        status: plain.status,
        message: plain.message as string | undefined,
        progress: plain.progress as number | undefined,
        artifact: plain.artifact as { title?: string; summary?: string; links?: unknown } | undefined,
        submitForReview: plain.submitForReview as boolean | undefined,
        reviewerId: plain.reviewerId as string | undefined,
        criteria: plain.criteria as string | undefined,
        schemeForType: (typeId: string) => PRESET_SCHEMES_BY_TYPE[typeId] ?? DEFAULT_SCHEME,
      });
      if (result.outcome === 'expired') {
        return { status: 422, body: { error: 'guard_rejected', reason: 'lease_expired', run: result.run } };
      }
      if (result.stale) return { status: 200, body: { ok: false, stale: true, run: result.run } };
      const outBody: Record<string, unknown> = { ok: true, stale: false, run: result.run };
      if (result.artifact) {
        outBody.artifact = artifactToApi(result.artifact);
        outBody.review = result.review ? reviewToApi(result.review) : null;
        if (result.taskRow) outBody.task = toApiRow(result.taskRow, getLabelIdsForTask(db, result.taskRow.id));
      }
      return { status: 200, body: outBody };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleControlRun = (runId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body) || typeof body.action !== 'string') throw new ValidationError('invalid_control_action');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      const result = controlRun(db, {
        runId,
        actorId,
        action: body.action,
        expectedVersion: body.expectedVersion,
        reason: body.reason as string | undefined,
      });
      return { status: 200, body: result };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListRuns = (opts?: { view?: string }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const view = opts?.view ?? 'active';
      if (!['active', 'running', 'waiting', 'exception', 'all'].includes(view)) {
        throw new ValidationError('invalid_workload_view');
      }
      return { status: 200, body: getAgentWorkload(db, { workspaceId, actorId, view: view as AgentWorkloadView }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetRunContext = (runId: string, opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    try {
      if (opts?.botAuth) {
        const botAuth = opts.botAuth;
        if (!botAuth.scopes.some((s) => (BOT_TOKEN_SCOPES as readonly string[]).includes(s))) {
          return { status: 403, body: { error: 'forbidden', reason: 'token_scope_missing' } };
        }
        const { unauth } = effectiveAuth(botAuth);
        if (unauth) return unauth;
        const row = getRunRow(db, runId);
        if (!row) return { status: 404, body: { error: 'not_found' } };
        if (row.bot_principal_id !== botAuth.principalId) {
          return { status: 403, body: { error: 'forbidden', reason: 'token_principal_mismatch' } };
        }
        const result = getRunExecutionContext(db, { runId, actorId: botAuth.principalId });
        return { status: 200, body: { run: runToApi(result.runRow), task: { ...result.task, allowedActions: deriveAllowedActions(botAuth.scopes) } } };
      }
      const unauth = authError();
      if (unauth) return unauth;
      const result = getRunExecutionContext(db, { runId, actorId });
      return { status: 200, body: { run: runToApi(result.runRow), task: { ...result.task, allowedActions: deriveAllowedActions(undefined) } } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleClaimNext = (body: unknown, opts?: { botAuth?: BotTokenAuthContext }): HandlerResult => {
    try {
      const { unauth, uid } = effectiveAuth(opts?.botAuth);
      if (unauth) return unauth;
      if (opts?.botAuth && !opts.botAuth.scopes.includes('run.claim')) {
        return { status: 403, body: { error: 'forbidden', reason: 'token_scope_missing', scope: 'run.claim' } };
      }
      const plain = isPlainObject(body) ? body : {};
      const result = claimNextRun(db, {
        workspaceId: opts?.botAuth?.workspaceId ?? workspaceId,
        actorId: uid,
        botPrincipalId: opts?.botAuth?.principalId,
        profileId: plain.profileId as string | undefined,
        projectId: plain.projectId as string | undefined,
        leaseTtlSeconds: plain.leaseTtlSeconds as number | undefined,
        scopes: opts?.botAuth?.scopes,
      });
      return { status: 200, body: { ok: true, claimed: result.claimed, taskClaimResult: result.claimed ? result.taskClaimResult : null } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return {
    handleGetRunContext,
    handleClaimNext,
    handleListRuns,
    handleListTaskRuns,
    handleCreateRun,
    handleGetRun,
    handleClaimRun,
    handleHeartbeatRun,
    handleAppendEvents,
    handleReportRun,
    handleControlRun,
  };
}
