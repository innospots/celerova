import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, type TaskDatabase } from '../src/modules/store/sqlite-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('Migration v9 交付与审核表', () => {
  it('artifact 版本唯一、review 同任务只能一个 pending 且可有多条历史已决定记录', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const table of ['artifact', 'review']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }
    const now = new Date().toISOString();
    db.prepare("INSERT INTO artifact (id, workspace_id, task_id, artifact_version, title, submitted_by, created_at) VALUES ('a1', 'ws-default', 't1', 1, 'v1', 'u-1', ?)").run(now);
    expect(() =>
      db.prepare("INSERT INTO artifact (id, workspace_id, task_id, artifact_version, title, submitted_by, created_at) VALUES ('a2', 'ws-default', 't1', 1, 'dup', 'u-1', ?)").run(now),
    ).toThrow(/UNIQUE constraint failed/);

    const insRev = (id: string, status: string) =>
      db.prepare("INSERT INTO review (id, workspace_id, task_id, artifact_id, artifact_version, status, created_by, created_at, updated_at) VALUES (?, 'ws-default', 't1', 'a1', 1, ?, 'u-1', ?, ?)").run(id, status, now, now);
    insRev('r1', 'approved');
    insRev('r2', 'changes_requested');
    insRev('r3', 'pending');
    expect(() => insRev('r4', 'pending')).toThrow(/UNIQUE constraint failed/); // 第二个 pending 拒绝
    db.close();
  });
});
