import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v11 AgentProfile / Run / RunEvent 表', () => {
  it('三张表及默认列存在，active Run 部分唯一索引生效且终态释放槽位', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const table of ['agent_profile', 'run', 'run_event']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }
    const versions = db.prepare('SELECT version FROM schema_migration ORDER BY version').all() as Array<{ version: number }>;
    expect(versions.at(-1)?.version).toBe(12);

    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO agent_profile (id, workspace_id, principal_id, display_name, created_at, updated_at) VALUES ('ap1', 'ws-default', 'bot-1', 'Bot 1', ?, ?)",
    ).run(now, now);
    const ap = db.prepare('SELECT adapter, claim_mode, max_attempts, enabled, control_caps_json FROM agent_profile WHERE id = ?').get('ap1') as Record<string, unknown>;
    expect(ap).toMatchObject({ adapter: 'external-pull', claim_mode: 'manual', max_attempts: 3, enabled: 1 });
    expect(() =>
      db.prepare(
        "INSERT INTO agent_profile (id, workspace_id, principal_id, display_name, created_at, updated_at) VALUES ('ap2', 'ws-default', 'bot-1', 'Bot dup', ?, ?)",
      ).run(now, now),
    ).toThrow(/UNIQUE constraint failed/);

    const insertRun = db.prepare(
      "INSERT INTO run (id, workspace_id, task_id, agent_profile_id, bot_principal_id, status, created_at, updated_at) VALUES (?, 'ws-default', 'task-x', 'ap1', 'bot-1', ?, ?, ?)",
    );
    for (const status of ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused']) {
      insertRun.run(`r-${status}`, status, now, now);
      expect(() => insertRun.run(`r-dup-${status}`, 'running', now, now)).toThrow(/UNIQUE constraint failed/);
      db.prepare('DELETE FROM run WHERE id = ?').run(`r-${status}`);
    }
    insertRun.run('r-term', 'succeeded', now, now);
    expect(() => insertRun.run('r-term-2', 'succeeded', now, now)).not.toThrow();
    db.close();
  });

  it('run_event 对 (run_id, event_id) 唯一去重并记录 is_stale 默认值', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    const now = new Date().toISOString();
    db.prepare("INSERT INTO run (id, workspace_id, task_id, agent_profile_id, bot_principal_id, created_at, updated_at) VALUES ('r1', 'ws-default', 't1', 'ap1', 'b1', ?, ?)").run(now, now);
    const insertEv = db.prepare("INSERT OR IGNORE INTO run_event (id, run_id, attempt, event_id, type, message, created_at) VALUES (?, 'r1', 1, ?, ?, '', ?)");
    expect(insertEv.run('e1', 'evt-1', 'log', now).changes).toBe(1);
    expect(insertEv.run('e2', 'evt-1', 'log', now).changes).toBe(0);
    expect(insertEv.run('e3', 'evt-2', 'late_result', now).changes).toBe(1);
    const rows = db.prepare('SELECT event_id, is_stale FROM run_event WHERE run_id = ? ORDER BY created_at, id').all('r1') as Array<{ event_id: string; is_stale: number }>;
    expect(rows.map((r) => r.event_id)).toEqual(['evt-1', 'evt-2']);
    expect(rows[0]!.is_stale).toBe(0);
    db.close();
  });
});
