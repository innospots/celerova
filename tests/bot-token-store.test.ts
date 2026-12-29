import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { BotTokenNotFoundError, PermissionDeniedError, ValidationError, AgentProfileNotFoundError } from '../src/modules/store/errors';
import { upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import {
  BOT_TOKEN_SCOPES,
  authenticateBotToken,
  issueBotToken,
  listBotTokens,
  revokeBotToken,
} from '../src/modules/store/bot-token-store';

const openDbs: TaskDatabase[] = [];
let db: TaskDatabase;
const T0 = '2026-12-29T11:00:00.000Z';
const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();

beforeEach(() => {
  db = openTaskDatabase(':memory:');
  openDbs.push(db);
});

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function profile() {
  return createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: 'Token Bot', projectIds: ['proj-default'] });
}

describe('Bot scoped API Token store', () => {
  it('签发仅返回一次明文 secret，落库为 sha256 哈希，API 对象不含 hash/secret', () => {
    const p = profile();
    const { token, secret } = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, name: '主凭证', nowIso: T0 });
    expect(secret.startsWith('celbot_')).toBe(true);
    expect(secret.length).toBeGreaterThanOrEqual(40);

    const expectedHash = createHash('sha256').update(secret).digest('hex');
    const dbRow = db.prepare('SELECT token_hash FROM bot_api_token WHERE id = ?').get(token.id as string) as { token_hash: string };
    expect(dbRow.token_hash).toBe(expectedHash);

    expect(JSON.stringify(token)).not.toContain(secret);
    expect(token).not.toHaveProperty('tokenHash');
    expect(token).not.toHaveProperty('token_hash');
    expect(token.status).toBe('active');
    expect(token.scopes).toEqual([...BOT_TOKEN_SCOPES]);
    expect(token.tokenPrefix).toBe(secret.slice(0, 12));

    const listed = listBotTokens(db, { workspaceId: 'ws-default', profileId: p.id });
    expect(listed).toHaveLength(1);
    expect(listed[0]).not.toHaveProperty('tokenHash');
    expect(JSON.stringify(listed[0])).not.toContain(secret);

    // audit 中也不含 secret
    const audits = db.prepare("SELECT payload_json FROM audit_event WHERE action LIKE 'bot_token.%'").all() as Array<{ payload_json: string }>;
    expect(audits.every((a) => !a.payload_json.includes(secret))).toBe(true);
  });

  it('权限与参数校验：非管理员不可签发/吊销；scope 与 ttl 非法拒绝', () => {
    const p = profile();
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'u-member', kind: 'user', role: 'member' });
    expect(() => issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-member', profileId: p.id })).toThrow(PermissionDeniedError);
    expect(() => issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, scopes: [] })).toThrow(ValidationError);
    expect(() => issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, scopes: ['task.delete'] })).toThrow(ValidationError);
    expect(() => issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, ttlDays: 0 })).toThrow(ValidationError);
    expect(() => issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: 'missing' })).toThrow(AgentProfileNotFoundError);

    const { token } = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, scopes: ['run.claim'] });
    expect(token.scopes).toEqual(['run.claim']);
    expect(() => revokeBotToken(db, { workspaceId: 'ws-default', tokenId: token.id, actorId: 'u-member' })).toThrow(PermissionDeniedError);
    expect(() => revokeBotToken(db, { workspaceId: 'ws-default', tokenId: 'missing', actorId: 'u-1' })).toThrow(BotTokenNotFoundError);
  });

  it('authenticateBotToken 验证有效期/吊销/principal 状态并更新 last_used_at；吊销幂等', () => {
    const p = profile();
    const { token, secret } = issueBotToken(db, {
      workspaceId: 'ws-default', actorId: 'u-1', profileId: p.id, scopes: ['run.claim', 'run.report'], ttlDays: 1, nowIso: T0,
    });
    const auth = authenticateBotToken(db, secret, at(60));
    expect(auth).not.toBeNull();
    expect(auth!.principalId).toBe(p.principalId);
    expect(auth!.scopes).toEqual(['run.claim', 'run.report']);
    const rowAfterUse = db.prepare('SELECT last_used_at FROM bot_api_token WHERE id = ?').get(token.id) as { last_used_at: string | null };
    expect(rowAfterUse.last_used_at).toBe(at(60));

    // 过期后拒绝
    expect(authenticateBotToken(db, secret, at(90000))).toBeNull();

    // 吊销幂等
    const revoked = revokeBotToken(db, { workspaceId: 'ws-default', tokenId: token.id, actorId: 'u-1', nowIso: at(100) });
    expect(revoked.status).toBe('revoked');
    const again = revokeBotToken(db, { workspaceId: 'ws-default', tokenId: token.id, actorId: 'u-1', nowIso: at(200) });
    expect(again.status).toBe('revoked');
    expect(authenticateBotToken(db, secret, at(300))).toBeNull();
    expect(authenticateBotToken(db, 'celbot_invalid', at(1))).toBeNull();

    // principal 被 disable 后即便 token active 也拒绝
    const p2 = profile2();
    const t2 = issueBotToken(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p2.id, nowIso: T0 });
    db.prepare("UPDATE principal SET status = 'disabled' WHERE id = ?").run(p2.principalId);
    expect(authenticateBotToken(db, t2.secret, at(1))).toBeNull();
  });
});

function profile2() {
  return createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: 'Token Bot 2', projectIds: ['proj-default'] });
}
