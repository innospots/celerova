import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';

const tmpDirs: string[] = [];
const openDbs: TaskDatabase[] = [];

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
  while (tmpDirs.length) fs.rmSync(tmpDirs.pop()!, { recursive: true, force: true });
});

function makeTmpDbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'celerova-json-db-'));
  tmpDirs.push(dir);
  return path.join(dir, 'tasks.sqlite');
}

function seedMinimal(db: TaskDatabase, id: string, title: string) {
  seedTaskRow(db, {
    id,
    title,
    statusId: 'todo',
    statusCategory: 'todo',
    priority: 'normal',
    workspaceId: 'ws-default',
    projectId: 'proj-default',
    typeId: 'Task',
  });
}

describe('JSON 文件持久化', () => {
  it('关闭后写入按表拆分的 .json 文件且不生成 sqlite 文件，重开自动恢复', () => {
    const dbPath = makeTmpDbPath();
    const jsonDir = dbPath.replace(/\.sqlite$/, '-json');

    const db1 = openTaskDatabase(dbPath);
    openDbs.push(db1);
    db1.transaction(() => {
      seedMinimal(db1, 't-json-1', '第一条 JSON 任务');
      seedMinimal(db1, 't-json-2', '第二条 JSON 任务');
    })();
    db1.close();

    const taskFile = path.join(jsonDir, 'task.json');
    expect(fs.existsSync(taskFile)).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(false);
    const saved = JSON.parse(fs.readFileSync(taskFile, 'utf8')) as Array<{ id: string; title: string }>;
    expect(saved.some((r) => r.id === 't-json-1' && r.title === '第一条 JSON 任务')).toBe(true);

    const db2 = openTaskDatabase(dbPath);
    openDbs.push(db2);
    const row = db2.prepare('SELECT id, title FROM task WHERE id = ?').get('t-json-2') as { title: string };
    expect(row.title).toBe('第二条 JSON 任务');
  });

  it('手工修改 .json 文件后重新打开直接生效（JSON 为唯一数据源）', () => {
    const dbPath = makeTmpDbPath();
    const jsonDir = dbPath.replace(/\.sqlite$/, '-json');
    const db1 = openTaskDatabase(dbPath);
    openDbs.push(db1);
    seedMinimal(db1, 't-edit-1', '修改前');
    db1.close();

    const taskFile = path.join(jsonDir, 'task.json');
    const rows = JSON.parse(fs.readFileSync(taskFile, 'utf8')) as Array<{ id: string; title: string }>;
    const target = rows.find((r) => r.id === 't-edit-1')!;
    target.title = '手工改过的标题';
    fs.writeFileSync(taskFile, JSON.stringify(rows, null, 2));

    const db2 = openTaskDatabase(dbPath);
    openDbs.push(db2);
    expect((db2.prepare('SELECT title FROM task WHERE id = ?').get('t-edit-1') as { title: string }).title).toBe('手工改过的标题');
  });

  it('首次遇到旧版 .sqlite 文件时自动导入迁移并转为 JSON 文件', () => {
    const dbPath = makeTmpDbPath();
    const jsonDir = dbPath.replace(/\.sqlite$/, '-json');
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE task (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        status_id TEXT NOT NULL,
        status_category TEXT NOT NULL,
        priority TEXT NOT NULL DEFAULT 'normal',
        estimate REAL,
        assignee_id TEXT,
        due_day TEXT,
        version INTEGER NOT NULL DEFAULT 1,
        data_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL
      );
      CREATE TABLE task_field_value_index (
        task_id TEXT NOT NULL,
        field_id TEXT NOT NULL,
        value_text TEXT,
        value_num REAL,
        PRIMARY KEY (task_id, field_id)
      );
      CREATE TABLE activity (
        id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE outbox (
        id TEXT PRIMARY KEY,
        topic TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        published_at TEXT
      );
    `);
    legacy
      .prepare('INSERT INTO task (id, title, status_id, status_category, priority, version, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('legacy-json-1', '旧库任务', 'todo', 'todo', 'high', 2, '{}', '2026-12-01T00:00:00.000Z');
    legacy.close();

    const db = openTaskDatabase(dbPath);
    openDbs.push(db);
    const row = db.prepare('SELECT title, workspace_id FROM task WHERE id = ?').get('legacy-json-1') as { title: string; workspace_id: string };
    expect(row.title).toBe('旧库任务');
    expect(row.workspace_id).toBe('ws-default');
    expect(fs.existsSync(path.join(jsonDir, 'task.json'))).toBe(true);
    expect(fs.existsSync(dbPath)).toBe(true);
  });
});
