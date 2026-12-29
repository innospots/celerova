import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v6 通知表', () => {
  it('notification 与 notification_preference 建表且通知聚合键按接收者唯一', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const table of ['notification', 'notification_preference']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }
    const now = new Date().toISOString();
    const ins = (id: string, recipient: string) =>
      db.prepare("INSERT INTO notification (id, workspace_id, recipient_id, kind, title, dedupe_key, created_at, updated_at, last_event_at) VALUES (?, 'ws-default', ?, 'mention', 't', 'mention:t1', ?, ?, ?)")
        .run(id, recipient, now, now, now);
    ins('nt-1', 'u-1');
    expect(() => ins('nt-2', 'u-1')).toThrow(/UNIQUE constraint failed/);
    ins('nt-3', 'u-other'); // 不同接收者同 dedupeKey 允许
    db.close();
  });
});
