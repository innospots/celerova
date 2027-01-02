import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { JsonDatabase } from '../src/modules/store/json-database';
import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase } from '../src/modules/store/sqlite-store';
import { runTaskMigrations } from '../src/modules/store/migrations';
import {
  canEditProjectTasks,
  canManageProject,
  canReadProject,
  createProjectRecord,
  getProjectRole,
  getWorkspaceRole,
  listVisibleProjects,
  setPrincipalStatus,
  setProjectMember,
  updateProjectRecord,
  upsertWorkspaceMember,
} from '../src/modules/store/organization-store';

const tmpFiles: string[] = [];
const openDbs: Array<JsonDatabase> = [];

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
  while (tmpFiles.length) {
    const f = tmpFiles.pop()!;
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(f + suffix)) fs.rmSync(f + suffix, { force: true });
    }
    const jsonDir = f.replace(/\.(sqlite3?|db)$/i, '') + '-json';
    if (fs.existsSync(jsonDir)) fs.rmSync(jsonDir, { recursive: true, force: true });
  }
});

function trackDb(db: JsonDatabase) {
  openDbs.push(db);
  return db;
}

function createLegacyV1Db(file: string) {
  const legacy = new DatabaseSync(file);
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
    .prepare(
      'INSERT INTO task (id, title, status_id, status_category, priority, assignee_id, version, data_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run('legacy-1', 'Legacy row', 'active', 'active', 'high', 'u-legacy-owner', 3, '{"ownerId":"u-legacy-owner"}', '2026-12-01T00:00:00.000Z');
  legacy.close();
}

describe('SQLite 版本化迁移', () => {
  it('新建库创建全部迁移版本与默认组织，重复执行迁移幂等', () => {
    const db = trackDb(openTaskDatabase(':memory:'));
    const versions = db.prepare('SELECT version FROM schema_migration ORDER BY version').all() as Array<{ version: number }>;
    expect(versions.map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);

    expect(getWorkspaceRole(db, 'u-demo-1', 'ws-default')).toBe('owner');
    expect(getProjectRole(db, 'proj-default', 'u-demo-1')).toBe('admin');

    runTaskMigrations(db);
    const again = db.prepare('SELECT COUNT(*) AS c FROM schema_migration').get() as { c: number };
    expect(again.c).toBe(12);
  });

  it('v3 迁移：初始化演示登录 principal u-1、重建多值索引表主键并创建字段字典表', () => {
    const db = trackDb(openTaskDatabase(':memory:'));
    expect(getWorkspaceRole(db, 'u-1', 'ws-default')).toBe('admin');
    expect(getProjectRole(db, 'proj-default', 'u-1')).toBe('admin');
    expect((db.prepare("SELECT status FROM principal WHERE id = 'u-1'").get() as { status: string }).status).toBe('active');

    db.prepare("INSERT INTO task_field_value_index (task_id, field_id, value_key, value_text, value_num) VALUES ('t1', 'tags', 'a', 'a', NULL)").run();
    db.prepare("INSERT INTO task_field_value_index (task_id, field_id, value_key, value_text, value_num) VALUES ('t1', 'tags', 'b', 'b', NULL)").run();
    expect((db.prepare("SELECT COUNT(*) AS c FROM task_field_value_index WHERE task_id = 't1' AND field_id = 'tags'").get() as { c: number }).c).toBe(2);

    for (const table of ['field_def', 'field_option', 'type_field']) {
      const found = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
      expect(found).toEqual({ name: table });
    }

    runTaskMigrations(db);
    expect((db.prepare("SELECT COUNT(*) AS c FROM project_member WHERE project_id = 'proj-default' AND principal_id = 'u-1'").get() as { c: number }).c).toBe(1);
  });

  it('v4 迁移：里程碑表创建、一条任务最多一个主里程碑约束', () => {
    const db = trackDb(openTaskDatabase(':memory:'));
    for (const table of ['milestone', 'milestone_task']) {
      expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).toEqual({ name: table });
    }
    const now = new Date().toISOString();
    db.prepare('INSERT INTO milestone (id, workspace_id, project_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('ms-1', 'ws-default', 'proj-default', 'M1', now, now);
    db.prepare('INSERT INTO milestone_task (milestone_id, task_id, relation_role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('ms-1', 't-a', 'primary', now, now);
    expect(() =>
      db.prepare('INSERT INTO milestone_task (milestone_id, task_id, relation_role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run('ms-1', 't-a', 'primary', now, now),
    ).toThrow(); // 主键已约束 (milestone_id, task_id)
    db.prepare('INSERT INTO milestone (id, workspace_id, project_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('ms-2', 'ws-default', 'proj-default', 'M2', now, now);
    expect(() =>
      db.prepare('INSERT INTO milestone_task (milestone_id, task_id, relation_role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
        .run('ms-2', 't-a', 'primary', now, now),
    ).toThrow(/UNIQUE constraint failed/); // 同一 task 在另一个里程碑也不能是 primary
    // 非 primary 的普通 member 关联同一 task 到多个里程碑允许
    db.prepare('INSERT INTO milestone_task (milestone_id, task_id, relation_role, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('ms-2', 't-a', 'member', now, now);
  });

  it('升级旧 4 表文件数据库：原数据保留且补齐 workspace/project/type/code/owner/created_at', () => {
    const file = path.join(os.tmpdir(), `celerova-legacy-${Date.now()}-${Math.random().toString(36).slice(2)}.sqlite`);
    tmpFiles.push(file);
    createLegacyV1Db(file);

    const db = trackDb(openTaskDatabase(file));
    const row = db.prepare('SELECT * FROM task WHERE id = ?').get('legacy-1') as Record<string, unknown>;
    expect(row.title).toBe('Legacy row');
    expect(row.version).toBe(3);
    expect(row.workspace_id).toBe('ws-default');
    expect(row.project_id).toBe('proj-default');
    expect(row.type_id).toBe('Task');
    expect(typeof row.code).toBe('string');
    expect(String(row.code).length).toBeGreaterThan(0);
    expect(row.owner_id).toBe('u-legacy-owner');
    expect(row.created_by).toBe('u-demo-1');
    expect(row.created_at).toBe('2026-12-01T00:00:00.000Z');
  });
});

describe('组织、项目与角色权限', () => {
  function setupOrg() {
    const db = trackDb(openTaskDatabase(':memory:'));
    upsertWorkspaceMember(db, { principalId: 'u-owner', name: 'Owner', role: 'owner' });
    upsertWorkspaceMember(db, { principalId: 'u-space-admin', name: 'Space Admin', role: 'admin' });
    upsertWorkspaceMember(db, { principalId: 'u-editor', name: 'Editor', role: 'member' });
    upsertWorkspaceMember(db, { principalId: 'u-viewer', name: 'Viewer', role: 'member' });
    upsertWorkspaceMember(db, { principalId: 'u-outsider', name: 'Outsider', role: 'member' });

    const privateProj = createProjectRecord(db, {
      workspaceId: 'ws-default', name: 'Private', ownerId: 'u-owner', visibility: 'private', actorId: 'u-owner',
    });
    const publicProj = createProjectRecord(db, {
      workspaceId: 'ws-default', name: 'Public', ownerId: 'u-owner', visibility: 'public', actorId: 'u-owner',
    });
    setProjectMember(db, { projectId: privateProj.id, principalId: 'u-editor', role: 'editor' });
    setProjectMember(db, { projectId: privateProj.id, principalId: 'u-viewer', role: 'viewer' });
    return { db, privateProj, publicProj };
  }

  it('私有项目仅 owner/project_member 可见可管理，空间管理员不隐式可见', () => {
    const { db, privateProj, publicProj } = setupOrg();
    expect(canReadProject(db, privateProj, 'u-owner')).toBe(true);
    expect(canReadProject(db, privateProj, 'u-space-admin')).toBe(false);
    expect(canEditProjectTasks(db, privateProj, 'u-space-admin')).toBe(false);

    expect(canEditProjectTasks(db, privateProj, 'u-editor')).toBe(true);
    expect(canManageProject(db, privateProj, 'u-editor')).toBe(false);
    expect(canReadProject(db, privateProj, 'u-viewer')).toBe(true);
    expect(canEditProjectTasks(db, privateProj, 'u-viewer')).toBe(false);
    expect(canManageProject(db, privateProj, 'u-viewer')).toBe(false);

    // 公开项目对工作空间成员可读但普通成员不可编辑；成员可通过显式项目角色获得编辑权
    expect(canReadProject(db, publicProj, 'u-outsider')).toBe(true);
    expect(canEditProjectTasks(db, publicProj, 'u-outsider')).toBe(false);

    const visibleIds = listVisibleProjects(db, 'ws-default', 'u-space-admin').map((p) => p.id);
    expect(visibleIds).toContain(publicProj.id);
    expect(visibleIds).not.toContain(privateProj.id);

    setPrincipalStatus(db, 'u-editor', 'disabled');
    expect(getProjectRole(db, privateProj.id, 'u-editor')).toBeNull();
    expect(canReadProject(db, privateProj, 'u-editor')).toBe(false);
  });

  it('guest 不能创建项目；项目重命名和归档更新版本', () => {
    const { db } = setupOrg();
    upsertWorkspaceMember(db, { principalId: 'u-guest', role: 'guest' });
    expect(() =>
      createProjectRecord(db, { workspaceId: 'ws-default', name: 'GuestProj', actorId: 'u-guest' }),
    ).toThrow();

    const proj = createProjectRecord(db, { workspaceId: 'ws-default', name: 'Rename me', actorId: 'u-editor' });
    expect(proj.version).toBe(1);
    expect(proj.visibility).toBe('private'); // 默认私有
    const renamed = updateProjectRecord(db, {
      projectId: proj.id, actorId: 'u-editor', name: 'Renamed', status: 'archived', expectedVersion: 1,
    });
    expect(renamed.name).toBe('Renamed');
    expect(renamed.status).toBe('archived');
    expect(renamed.version).toBe(2);
    expect(listVisibleProjects(db, 'ws-default', 'u-editor').map((p) => p.id)).not.toContain(proj.id);
    expect(listVisibleProjects(db, 'ws-default', 'u-editor', { includeArchived: true }).map((p) => p.id)).toContain(proj.id);
    expect(() =>
      updateProjectRecord(db, { projectId: proj.id, actorId: 'u-editor', name: 'Stale', expectedVersion: 1 }),
    ).toThrow('Version conflict');
  });
});
