import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as rootGetContext } from '../src/app/api/v1/runs/[id]/context/route';
import { GET as shellGetContext } from '../apps/web-shell/src/app/api/v1/runs/[id]/context/route';
import { GET as rootGetCapabilities } from '../src/app/api/v1/capabilities/route';
import { GET as shellGetCapabilities } from '../apps/web-shell/src/app/api/v1/capabilities/route';

import { getDefaultTaskDatabase, getRunHandlersForActor } from '../src/modules/server/default-handlers';
import { createFieldDefinition } from '../src/modules/store/field-store';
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

const get = (path: string, headers?: Record<string, string>) =>
  new Request(`http://localhost${path}`, { headers: headers ?? {} });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('Run context 与 capabilities 路由', () => {
  it('GET /runs/[id]/context 裁剪字段且按 Bot 归属与 scope 校验，人类可读权限生效', async () => {
    const db = getDefaultTaskDatabase();
    createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-1', key: 'safeEnv', label: '环境', valueType: 'text' });
    createFieldDefinition(db, { workspaceId: 'ws-default', actorId: 'u-1', key: 'secretKey', label: '密钥', valueType: 'text', settings: { sensitive: true } });
    db.prepare("UPDATE task SET data_json = ? WHERE id = 'seed-1'").run(JSON.stringify({ safeEnv: 'staging', secretKey: 'TOP_SECRET' }));

    const pA = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '上下文 Bot A', projectIds: ['proj-default'] });
    const pB = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '上下文 Bot B', projectIds: ['proj-default'] });
    const runA = (getRunHandlersForActor('u-1').handleCreateRun('seed-1', { profileId: pA.id }).body as { run: { id: string } }).run;

    const tokenA = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: pA.id, scopes: ['run.heartbeat'] }).secret;
    const tokenB = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: pB.id }).secret;

    const res = await rootGetContext(get(`/api/v1/runs/${runA.id}/context`, { Authorization: `Bearer ${tokenA}` }), ctx(runA.id));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.task.customFields.safeEnv).toBe('staging');
    expect(body.task.fieldLabels.safeEnv).toBe('环境');
    expect(JSON.stringify(body)).not.toContain('TOP_SECRET');
    expect(body.task.allowedActions).toEqual(['run.heartbeat']); // 按 token scope

    // token B 操作 Bot A 的 Run -> 403
    const cross = await rootGetContext(get(`/api/v1/runs/${runA.id}/context`, { Authorization: `Bearer ${tokenB}` }), ctx(runA.id));
    expect(cross.status).toBe(403);
    expect((await cross.json()).reason).toBe('token_principal_mismatch');

    // 人类 session 可读任务 200；shell 无 cookie 无 token 401
    expect((await rootGetContext(get(`/api/v1/runs/${runA.id}/context`, { cookie: 'pactor_demo_session=admin' }), ctx(runA.id))).status).toBe(200);
    expect((await shellGetContext(get(`http://localhost/api/v1/runs/${runA.id}/context`), ctx(runA.id))).status).toBe(401);
  });

  it('GET /capabilities 返回能力描述与调用者视角（Bot token / 人类 / shell 未登录 401）', async () => {
    const db = getDefaultTaskDatabase();
    const p = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '能力 Bot', projectIds: ['proj-default'] });
    const secret = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, scopes: ['run.claim', 'run.report'] }).secret;

    const botRes = await rootGetCapabilities(get('/api/v1/capabilities', { Authorization: `Bearer ${secret}` }));
    expect(botRes.status).toBe(200);
    const botBody = await botRes.json();
    expect(botBody.features.agentRuns).toBe(true);
    expect(botBody.agentRun.statuses).toHaveLength(9);
    expect(botBody.agentRun.botScopes).toContain('run.claim');
    expect(botBody.caller).toMatchObject({ kind: 'bot', principalId: p.principalId, scopes: ['run.claim', 'run.report'] });
    expect(botBody.caller.allowedActions).toContain('run.report');

    const humanRes = await rootGetCapabilities(get('/api/v1/capabilities', { cookie: 'pactor_demo_session=admin' }));
    expect((await humanRes.json()).caller.kind).toBe('user');

    expect((await rootGetCapabilities(get('/api/v1/capabilities', { Authorization: 'Bearer celbot_bad' }))).status).toBe(401);
    expect((await shellGetCapabilities(get('http://localhost/api/v1/capabilities'))).status).toBe(401);
    expect((await shellGetCapabilities(get('http://localhost/api/v1/capabilities', { Authorization: `Bearer ${secret}` }))).status).toBe(200);
  });
});
