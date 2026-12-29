import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v7 标签表', () => {
  it('label 与 task_label 建表、联合主键防重复关联', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const table of ['label', 'task_label']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }
    const now = new Date().toISOString();
    db.prepare("INSERT INTO label (id, workspace_id, name, created_by, created_at, updated_at) VALUES ('lbl-1', 'ws-default', '回归测试', 'u-demo-1', ?, ?)").run(now, now);
    db.prepare('INSERT INTO task_label (task_id, label_id, created_at) VALUES (?, ?, ?)').run('t1', 'lbl-1', now);
    expect(() =>
      db.prepare('INSERT INTO task_label (task_id, label_id, created_at) VALUES (?, ?, ?)').run('t1', 'lbl-1', now),
    ).toThrow(/UNIQUE constraint failed/);
    expect((db.prepare("SELECT color_token, lifecycle FROM label WHERE id = 'lbl-1'").get())).toEqual({ color_token: 'gray', lifecycle: 'active' });
    db.close();
  });
});
