import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listTokens, POST as issueToken } from '../src/app/api/v1/agent-profiles/[id]/tokens/route';
import { DELETE as revokeToken } from '../src/app/api/v1/bot-tokens/[id]/route';
import { POST as shellIssueToken } from '../apps/web-shell/src/app/api/v1/agent-profiles/[id]/tokens/route';
import { DELETE as shellRevokeToken } from '../apps/web-shell/src/app/api/v1/bot-tokens/[id]/route';
import { POST as createProfile } from '../src/app/api/v1/agent-profiles/route';
import { getDefaultTaskDatabase } from '../src/modules/server/default-handlers';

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

const req = (url: string, method = 'GET', body?: unknown, cookie?: string) =>
  new Request(`http://localhost${url}`, {
    method,
    ...((body !== undefined || cookie)
      ? { headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) } }
      : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
  delete process.env.TASK_ACTOR_ID;
});

describe('Bot Token 管理 REST 接口', () => {
  it('签发/列表/吊销幂等闭环，列表不泄露 hash 或明文，shell 双端可用', async () => {
    const admin = 'pactor_demo_session=admin';
    const prof = (await (await createProfile(req('/api/v1/agent-profiles', 'POST', { name: '凭证管理 Bot', projectIds: ['proj-default'] }, admin))).json()).profile;

    const issued = await issueToken(req(`/api/v1/agent-profiles/${prof.id}/tokens`, 'POST', { name: '短期执行', scopes: ['run.claim', 'run.report'], ttlDays: 7 }, admin), ctx(prof.id));
    expect(issued.status).toBe(201);
    const body = await issued.json();
    expect(body.secret).toMatch(/^celbot_/);
    expect(body.token.scopes).toEqual(['run.claim', 'run.report']);
    expect(body.token.expiresAt).toBeTruthy();

    const listed = await listTokens(req(`/api/v1/agent-profiles/${prof.id}/tokens`, 'GET', undefined, admin), ctx(prof.id));
    expect(listed.status).toBe(200);
    const listBody = await listed.json();
    expect(listBody.tokens).toHaveLength(1);
    expect(listBody.tokens[0]).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(listBody)).not.toContain(body.secret);

    const revoked = await revokeToken(req(`/api/v1/bot-tokens/${body.token.id}`, 'DELETE', undefined, admin), ctx(body.token.id));
    expect(revoked.status).toBe(200);
    expect((await revoked.json()).token.status).toBe('revoked');
    const again = await revokeToken(req(`/api/v1/bot-tokens/${body.token.id}`, 'DELETE', undefined, admin), ctx(body.token.id));
    expect(again.status).toBe(200);
    expect((await revokeToken(req('/api/v1/bot-tokens/missing', 'DELETE', undefined, admin), ctx('missing'))).status).toBe(404);

    // shell 签发与吊销
    expect((await shellIssueToken(req('http://localhost/api/v1/agent-profiles/' + prof.id + '/tokens', 'POST', {}), ctx(prof.id))).status).toBe(401);
    const sIss = await shellIssueToken(req('http://localhost/api/v1/agent-profiles/' + prof.id + '/tokens', 'POST', {}, admin), ctx(prof.id));
    expect(sIss.status).toBe(201);
    const sToken = (await sIss.json()).token;
    const sRev = await shellRevokeToken(req('http://localhost/api/v1/bot-tokens/' + sToken.id, 'DELETE', undefined, admin), ctx(sToken.id));
    expect(sRev.status).toBe(200);
  });

  it('非 workspace 管理员不能查看/签发/吊销 Token', async () => {
    const admin = 'pactor_demo_session=admin';
    const prof = (await (await createProfile(req('/api/v1/agent-profiles', 'POST', { name: '权限 Token Bot' }, admin))).json()).profile;
    const issued = (await (await issueToken(req(`/api/v1/agent-profiles/${prof.id}/tokens`, 'POST', {}, admin), ctx(prof.id))).json());

    const db = getDefaultTaskDatabase();
    const now = new Date().toISOString();
    db.prepare("INSERT INTO principal (id, kind, name, status, created_at, updated_at) VALUES ('u-plain-t', 'user', '普通', 'active', ?, ?)").run(now, now);
    db.prepare("INSERT INTO membership (workspace_id, principal_id, role, created_at) VALUES ('ws-default', 'u-plain-t', 'member', ?)").run(now);
    process.env.TASK_ACTOR_ID = 'u-plain-t';

    expect((await listTokens(req(`/api/v1/agent-profiles/${prof.id}/tokens`), ctx(prof.id))).status).toBe(403);
    expect((await issueToken(req(`/api/v1/agent-profiles/${prof.id}/tokens`, 'POST', {}), ctx(prof.id))).status).toBe(403);
    expect((await revokeToken(req(`/api/v1/bot-tokens/${issued.token.id}`, 'DELETE'), ctx(issued.token.id))).status).toBe(403);
  });
});
