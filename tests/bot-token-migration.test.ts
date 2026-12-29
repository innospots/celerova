import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v12 bot_api_token 表', () => {
  it('表结构、默认值与 token_hash 唯一约束存在，迁移版本到 12', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    const versions = (db.prepare('SELECT version FROM schema_migration ORDER BY version').all() as Array<{ version: number }>).map((r) => r.version);
    expect(versions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO bot_api_token (id, workspace_id, principal_id, agent_profile_id, name, token_hash, token_prefix, created_by, created_at) VALUES ('bt1', 'ws-default', 'b1', 'ap1', '默认', 'hash-1', 'celbot_abc', 'u-1', ?)",
    ).run(now);
    const row = db.prepare('SELECT status, scopes_json, expires_at FROM bot_api_token WHERE id = ?').get('bt1') as Record<string, unknown>;
    expect(row.status).toBe('active');
    expect(JSON.parse(String(row.scopes_json))).toEqual(['run.claim', 'run.heartbeat', 'run.events', 'run.report']);
    expect(row.expires_at).toBeNull();

    expect(() =>
      db.prepare(
        "INSERT INTO bot_api_token (id, workspace_id, principal_id, agent_profile_id, name, token_hash, token_prefix, created_by, created_at) VALUES ('bt2', 'ws-default', 'b2', 'ap2', '重复', 'hash-1', 'celbot_xyz', 'u-1', ?)",
      ).run(now),
    ).toThrow(/UNIQUE constraint failed/);
    db.close();
  });
});
