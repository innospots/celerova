import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v8 保存筛选与固定导航表', () => {
  it('saved_query 与 navigation_entry 建表与唯一约束正确', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const table of ['saved_query', 'navigation_entry']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }
    const now = new Date().toISOString();
    db.prepare("INSERT INTO saved_query (id, workspace_id, name, owner_id, created_at, updated_at) VALUES ('sq-1', 'ws-default', '高优任务', 'u-1', ?, ?)").run(now, now);
    expect(() =>
      db.prepare("INSERT INTO saved_query (id, workspace_id, name, owner_id, created_at, updated_at) VALUES ('sq-2', 'ws-default', '高优任务', 'u-1', ?, ?)").run(now, now),
    ).toThrow(/UNIQUE constraint failed/);
    // 不同用户允许同名
    db.prepare("INSERT INTO saved_query (id, workspace_id, name, owner_id, created_at, updated_at) VALUES ('sq-3', 'ws-default', '高优任务', 'u-2', ?, ?)").run(now, now);

    const insNav = (id: string) =>
      db.prepare("INSERT INTO navigation_entry (id, workspace_id, owner_id, kind, ref_id, field_id, title, created_at, updated_at) VALUES (?, 'ws-default', 'u-1', 'dimension', '', 'priority', '优先级', ?, ?)").run(id, now, now);
    insNav('nav-1');
    expect(() => insNav('nav-2')).toThrow(/UNIQUE constraint failed/);
    db.close();
  });
});
