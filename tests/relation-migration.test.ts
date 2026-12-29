import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v10 任务关系表与 parent_id', () => {
  it('task 增补 parent_id 列，relation 表存在且唯一约束正确', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    const cols = db.prepare('PRAGMA table_info(task)').all() as Array<{ name: string }>;
    expect(cols.some((c) => c.name === 'parent_id')).toBe(true);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'relation'").get()).toEqual({ name: 'relation' });

    const now = new Date().toISOString();
    db.prepare("INSERT INTO relation (id, workspace_id, source_task_id, target_task_id, type, created_by, created_at) VALUES ('r1', 'ws-default', 'a', 'b', 'depends_on', 'u-1', ?)").run(now);
    expect(() =>
      db.prepare("INSERT INTO relation (id, workspace_id, source_task_id, target_task_id, type, created_by, created_at) VALUES ('r2', 'ws-default', 'a', 'b', 'depends_on', 'u-1', ?)").run(now),
    ).toThrow(/UNIQUE constraint failed/);
    // 不同类型同方向允许
    db.prepare("INSERT INTO relation (id, workspace_id, source_task_id, target_task_id, type, created_by, created_at) VALUES ('r3', 'ws-default', 'a', 'b', 'relates_to', 'u-1', ?)").run(now);
    db.close();
  });
});
