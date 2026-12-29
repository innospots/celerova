import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as rootClaim } from '../src/app/api/v1/runs/[id]/claim/route';
import { POST as rootHeartbeat } from '../src/app/api/v1/runs/[id]/heartbeat/route';
import { POST as rootEvents } from '../src/app/api/v1/runs/[id]/events/route';
import { POST as rootReport } from '../src/app/api/v1/runs/[id]/report/route';
import { POST as shellClaim } from '../apps/web-shell/src/app/api/v1/runs/[id]/claim/route';
import { POST as shellHeartbeat } from '../apps/web-shell/src/app/api/v1/runs/[id]/heartbeat/route';
import { POST as shellReport } from '../apps/web-shell/src/app/api/v1/runs/[id]/report/route';

import { getDefaultTaskDatabase, getRunHandlersForActor } from '../src/modules/server/default-handlers';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import { issueBotToken, revokeBotToken } from '../src/modules/store/bot-token-store';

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

const req = (url: string, body?: unknown, headers?: Record<string, string>) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(headers ?? {}) },
    body: JSON.stringify(body ?? {}),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

function seedBotRun(taskId: string, botName: string) {
  const db = getDefaultTaskDatabase();
  const profile = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: botName, projectIds: ['proj-default'] });
  const run = getRunHandlersForActor('u-1').handleCreateRun(taskId, { profileId: profile.id });
  return { db, profile, runId: (run.body as { run: { id: string } }).run.id };
}

describe('Bot 独立 scoped API Token 执行鉴权', () => {
  it('外部无 cookie 凭 Bearer / x-bot-token 在根与 web-shell 完成 claim→heartbeat→events→report', async () => {
    const { db, runId, profile } = seedBotRun('seed-1', '鉴权 Bot A');
    const { secret } = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: profile.id });

    const claimRes = await rootClaim(req(`/api/v1/runs/${runId}/claim`, {}, { Authorization: `Bearer ${secret}` }), ctx(runId));
    expect(claimRes.status).toBe(200);
    const claimBody = await claimRes.json();
    expect(claimBody.ok).toBe(true);
    expect(claimBody.leaseToken).toBeTruthy();
    const leaseToken = claimBody.leaseToken as string;

    const hbRes = await shellHeartbeat(req(`/api/v1/runs/${runId}/heartbeat`, { leaseToken, progress: 20 }, { 'x-bot-token': secret }), ctx(runId));
    expect(hbRes.status).toBe(200);
    expect((await hbRes.json()).run.progress).toBe(20);

    const evRes = await rootEvents(req(`/api/v1/runs/${runId}/events`, { leaseToken, events: [{ type: 'log', message: '外部 Bot 执行日志' }] }, { Authorization: `Bearer ${secret}` }), ctx(runId));
    expect(evRes.status).toBe(200);
    expect((await evRes.json()).inserted).toBe(1);

    const reportRes = await shellReport(req(`/api/v1/runs/${runId}/report`, { leaseToken, status: 'succeeded', message: '外部 Bot 独立完成' }, { Authorization: `Bearer ${secret}` }), ctx(runId));
    expect(reportRes.status).toBe(200);
    const repBody = await reportRes.json();
    expect(repBody.ok).toBe(true);
    expect(repBody.run.status).toBe('succeeded');

    const audit = db.prepare("SELECT actor_id FROM audit_event WHERE action = 'run.claimed' ORDER BY created_at DESC LIMIT 1").get() as { actor_id: string };
    expect(audit.actor_id).toBe(profile.principalId); // 审计记录 Bot principal 而非人类
  });

  it('scope 不足 403、跨 Bot Run 拒绝 403 token_principal_mismatch', async () => {
    const { db, profile: profA, runId: runA2 } = seedBotRun('seed-1', '受限 Bot A');
    const { profile: profB, runId: runB } = seedBotRun('seed-2', '另一个 Bot B');

    const claimOnly = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: profA.id, scopes: ['run.claim'] }).secret;
    const fullA = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: profA.id }).secret;
    void profB;

    // 受限 token claim 自己任务成功
    const c1 = await rootClaim(req(`/api/v1/runs/${runA2}/claim`, {}, { Authorization: `Bearer ${claimOnly}` }), ctx(runA2));
    expect(c1.status).toBe(200);
    const lease1 = (await c1.json()).leaseToken as string;

    // 用受限 token 心跳/上报 -> scope 不足 403
    const hbForbidden = await rootHeartbeat(req(`/api/v1/runs/${runA2}/heartbeat`, { leaseToken: lease1 }, { Authorization: `Bearer ${claimOnly}` }), ctx(runA2));
    expect(hbForbidden.status).toBe(403);
    expect(await hbForbidden.json()).toMatchObject({ error: 'forbidden', reason: 'token_scope_missing', scope: 'run.heartbeat' });

    // token A 操作 Bot B 的 Run -> 403 token_principal_mismatch
    const crossBot = await rootClaim(req(`/api/v1/runs/${runB}/claim`, {}, { Authorization: `Bearer ${fullA}` }), ctx(runB));
    expect(crossBot.status).toBe(403);
    expect((await crossBot.json()).reason).toBe('token_principal_mismatch');

    // 人类 session（无 Bot token）原有行为仍可正常 claim Bot B 的 Run（管理员模拟）
    const humanClaim = await rootClaim(req(`/api/v1/runs/${runB}/claim`, {}, { cookie: 'pactor_demo_session=admin' }), ctx(runB));
    expect(humanClaim.status).toBe(200);
  });

  it('无效或已吊销 token 即使带 admin cookie 也返回 401，绝不回落到人类身份', async () => {
    const { db, profile, runId } = seedBotRun('seed-1', '吊销 Bot');
    const { token, secret } = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: profile.id });

    const badBearer = await rootClaim(req(`/api/v1/runs/${runId}/claim`, {}, { Authorization: 'Bearer celbot_not_exist', cookie: 'pactor_demo_session=admin' }), ctx(runId));
    expect(badBearer.status).toBe(401);
    expect(await badBearer.json()).toEqual({ error: 'unauthenticated' });

    revokeBotToken(db, { workspaceId: 'ws-default', tokenId: token.id, actorId: 'u-1' });
    // 吊销后无 cookie 在 shell 与 root 都 401，带 admin cookie 也 401
    expect((await shellClaim(req(`/api/v1/runs/${runId}/claim`, {}, { Authorization: `Bearer ${secret}` }), ctx(runId))).status).toBe(401);
    expect((await rootClaim(req(`/api/v1/runs/${runId}/claim`, {}, { Authorization: `Bearer ${secret}`, cookie: 'pactor_demo_session=admin' }), ctx(runId))).status).toBe(401);
    // Run 仍未被误领用
    const runStatus = db.prepare('SELECT status FROM run WHERE id = ?').get(runId) as { status: string };
    expect(runStatus.status).toBe('queued');
  });
});
