import { afterEach, describe, expect, it } from 'vitest';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import {
  GuardRejectedError,
  VersionConflictError,
  openTaskDatabase,
  seedTaskRow,
  transitionTaskInTransaction,
} from '../src/modules/store/sqlite-store.js';

const SCHEME: StatusSchemeDefinition = {
  defaultStatus: 'open',
  statuses: [
    { id: 'open', category: 'todo', enabled: true },
    { id: 'doing', category: 'active', enabled: true },
    { id: 'closed', category: 'done', terminal: true, enabled: true },
  ],
  transitions: [
    { from: 'open', to: 'doing', enabled: true, requiredFields: ['ownerId'] },
    { from: 'doing', to: 'closed', enabled: true },
  ],
};

const dbs: Array<ReturnType<typeof openTaskDatabase>> = [];
function makeDb() {
  const db = openTaskDatabase(':memory:');
  dbs.push(db);
  seedTaskRow(db, {
    id: 't-1', title: 'First', statusId: 'open', statusCategory: 'todo',
    data: { ownerId: 'u-1' }, fieldIndex: { ownerId: 'u-1' },
  });
  return db;
}

afterEach(() => {
  while (dbs.length) dbs.pop()!.close();
});

function counts(db: ReturnType<typeof openTaskDatabase>) {
  const one = (sql: string) => (db.prepare(sql).get() as { c: number }).c;
  const row = db.prepare('SELECT version, status_id, status_category FROM task WHERE id = ?').get('t-1') as { version: number; status_id: string; status_category: string };
  return {
    task: row,
    version: row.version,
    idx: one('SELECT COUNT(*) AS c FROM task_field_value_index'),
    activity: one('SELECT COUNT(*) AS c FROM activity'),
    outbox: one('SELECT COUNT(*) AS c FROM outbox'),
  };
}

describe('SQLite 四表同事务与乐观锁', () => {
  it('成功迁移：task 版本与类别更新，索引/activity/outbox 各写入且同事务提交', () => {
    const db = makeDb();
    const result = transitionTaskInTransaction(db, {
      taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
      actorPermissions: new Set(), scheme: SCHEME, fieldIndex: { ownerId: 'u-1' },
      now: () => '2026-11-12T08:00:00.000Z',
    });
    expect(result).toEqual({ taskId: 't-1', statusId: 'doing', statusCategory: 'active', version: 2 });
    const after = counts(db);
    expect(after.version).toBe(2);
    expect(after.task.status_id).toBe('doing');
    expect(after.task.status_category).toBe('active'); // 服务端 scheme 推导类别，非客户端传入
    expect(after.idx).toBe(1);
    expect(after.activity).toBe(1);
    expect(after.outbox).toBe(1);
  });

  it('守卫拒绝（fieldIndex 试图清空必填字段）整事务回滚，索引表不被脏写', () => {
    const db = makeDb();
    expect(() =>
      transitionTaskInTransaction(db, {
        taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
        actorPermissions: new Set(), scheme: SCHEME, fieldIndex: { ownerId: '' },
      }),
    ).toThrow(GuardRejectedError);
    const after = counts(db);
    expect(after.version).toBe(1);
    expect(after.activity).toBe(0);
    expect(after.outbox).toBe(0);
    expect(db.prepare('SELECT value_text FROM task_field_value_index WHERE task_id=? AND field_id=?').get('t-1', 'ownerId')).toEqual({ value_text: 'u-1' });
  });

  it('模拟 outbox 前崩溃：task/索引/activity 已执行写入也全部回滚', () => {
    const db = makeDb();
    expect(() =>
      transitionTaskInTransaction(db, {
        taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
        actorPermissions: new Set(), scheme: SCHEME, fieldIndex: { ownerId: 'u-2' },
        faultBeforeOutbox: () => { throw new Error('simulated crash'); },
      }),
    ).toThrow('simulated crash');
    const after = counts(db);
    expect(after.version).toBe(1);
    expect(after.activity).toBe(0);
    expect(after.outbox).toBe(0);
    expect(db.prepare('SELECT value_text FROM task_field_value_index WHERE task_id=? AND field_id=?').get('t-1', 'ownerId')).toEqual({ value_text: 'u-1' });
  });

  it('乐观锁：同一 expectedVersion 第二次执行抛 VersionConflictError', () => {
    const db = makeDb();
    transitionTaskInTransaction(db, {
      taskId: 't-1', toStatusId: 'doing', expectedVersion: 1, actorId: 'u-1',
      actorPermissions: new Set(), scheme: SCHEME,
    });
    expect(() =>
      transitionTaskInTransaction(db, {
        taskId: 't-1', toStatusId: 'closed', expectedVersion: 1, actorId: 'u-1',
        actorPermissions: new Set(), scheme: SCHEME,
      }),
    ).toThrow(VersionConflictError);
    expect(counts(db).version).toBe(2);
    expect(counts(db).activity).toBe(1);
  });
});
