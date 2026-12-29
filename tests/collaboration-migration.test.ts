import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v5 协作表结构', () => {
  it('comment/comment_revision/comment_mention/task_participant 建表与唯一约束正确', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const table of ['comment', 'comment_revision', 'comment_mention', 'task_participant']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }

    const now = new Date().toISOString();
    db.prepare("INSERT INTO comment (id, workspace_id, task_id, body, created_by, created_at, updated_at) VALUES ('cm-1', 'ws-default', 't1', 'hi', 'u-demo-1', ?, ?)").run(now, now);
    db.prepare('INSERT INTO comment_mention (comment_id, principal_id, created_at) VALUES (?, ?, ?)').run('cm-1', 'u-1', now);
    expect(() =>
      db.prepare('INSERT INTO comment_mention (comment_id, principal_id, created_at) VALUES (?, ?, ?)').run('cm-1', 'u-1', now),
    ).toThrow(/UNIQUE constraint failed/);

    db.prepare("INSERT INTO task_participant (task_id, principal_id, role, events_json, created_at) VALUES ('t1', 'u-1', 'watcher', '[]', ?)").run(now);
    expect(() =>
      db.prepare("INSERT INTO task_participant (task_id, principal_id, role, events_json, created_at) VALUES ('t1', 'u-1', 'watcher', '[]', ?)").run(now),
    ).toThrow(/UNIQUE constraint failed/);
  });
});
