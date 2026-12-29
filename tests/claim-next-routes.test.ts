import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as agentClaimRoot } from '../src/app/api/v1/agent/runs/claim/route';
import { POST as claimNextRoot } from '../src/app/api/v1/runs/claim-next/route';
import { POST as agentClaimShell } from '../apps/web-shell/src/app/api/v1/agent/runs/claim/route';

import { getDefaultTaskDatabase, getRunHandlersForActor } from '../src/modules/server/default-handlers';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import { issueBotToken } from '../src/modules/store/bot-token-store';

function resetGlobals() {
  const gs = globalThis as unknown as {
    __celerovaTaskDb?: { close(): void };
    __celerovaTaskHandlers?: unknown;
    __celerovaProjectHandlers?: unknown;
  };
  gs.__celerovaTaskDb?.close();
  delete gs.__celerovaTaskDb;
  delete gs.__celerovaTaskHandlers;
  delete gs.__celerovaProjectHandlers;
}

const post = (path: string, body?: unknown, headers?: Record<string, string>) =>
  new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
    body: JSON.stringify(body ?? {}),
  });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('POST claim-next 拉取领取路由', () => {
  it('Bot token 无 cookie 拉取自己队列并受 scope 约束；不替其他 Bot 领活', async () => {
    const db = getDefaultTaskDatabase();
    const pA = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '拉取 Bot A', projectIds: ['proj-default'] });
    const pB = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '拉取 Bot B', projectIds: ['proj-default'] });
    const h = getRunHandlersForActor('u-1');
    const rA = (h.handleCreateRun('seed-1', { profileId: pA.id }).body as { run: { id: string } }).run.id;
    const rB = (h.handleCreateRun('seed-2', { profileId: pB.id }).body as { run: { id: string } }).run.id;

    const tokenA = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: pA.id, scopes: ['run.claim', 'run.report'] }).secret;
    const noClaimToken = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: pA.id, scopes: ['run.report'] }).secret;

    const res = await agentClaimRoot(post('/api/v1/agent/runs/claim', {}, { Authorization: `Bearer ${tokenA}` }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ok).toBe(true);
    expect(body.claimed).toBe(true);
    expect(body.taskClaimResult.runId).toBe(rA);
    expect(body.taskClaimResult.leaseToken).toBeTruthy();
    expect(body.taskClaimResult.task.title).toBeTruthy();
    expect(body.taskClaimResult.task.allowedActions).toEqual(['run.report', 'artifact.submit', 'feedback.request']);

    // 队列空后再拉返回 claimed:false，且不会把 Bot B 的排队任务领走
    const empty = await (await agentClaimRoot(post('/api/v1/agent/runs/claim', { botPrincipalId: pB.principalId }, { Authorization: `Bearer ${tokenA}` }))).json();
    expect(empty.claimed).toBe(false);
    expect(empty.taskClaimResult).toBeNull();
    expect(db.prepare('SELECT status FROM run WHERE id = ?').get(rB)).toEqual({ status: 'queued' });

    // 缺 run.claim scope -> 403
    const noScope = await agentClaimRoot(post('/api/v1/agent/runs/claim', {}, { Authorization: `Bearer ${noClaimToken}` }));
    expect(noScope.status).toBe(403);
    expect((await noScope.json()).reason).toBe('token_scope_missing');

    // web-shell 无 cookie 无 token -> 401；带 token 无 cookie -> 200
    expect((await agentClaimShell(post('/api/v1/agent/runs/claim'))).status).toBe(401);
    const shellRes = await agentClaimShell(post('/api/v1/agent/runs/claim', {}, { Authorization: `Bearer ${tokenA}` }));
    expect(shellRes.status).toBe(200);
    expect((await shellRes.json()).claimed).toBe(false);
  });

  it('别名路由支持人类按 profileId 代领（无 profileId 400）', async () => {
    const db = getDefaultTaskDatabase();
    const p = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '别名 Bot', projectIds: ['proj-default'] });
    getRunHandlersForActor('u-1').handleCreateRun('seed-4', { profileId: p.id });

    const admin = 'pactor_demo_session=admin';
    const res = await claimNextRoot(post('/api/v1/runs/claim-next', { profileId: p.id }, { cookie: admin }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.claimed).toBe(true);
    expect(body.taskClaimResult.task.allowedActions).toContain('run.heartbeat');

    const missing = await claimNextRoot(post('/api/v1/runs/claim-next', {}, { cookie: admin }));
    expect(missing.status).toBe(400);
  });
});
