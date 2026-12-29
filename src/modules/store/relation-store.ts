import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import {
  GuardRejectedError,
  PermissionDeniedError,
  RelationNotFoundError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import {
  canEditProjectTasks,
  canReadProject,
  getProjectById,
  type ProjectRecord,
} from './organization-store';
import type { TaskTableRow } from './sqlite-store';

export type RelationType = 'depends_on' | 'relates_to';

export interface RelationRecord {
  id: string;
  workspaceId: string;
  sourceTaskId: string;
  targetTaskId: string;
  type: RelationType;
  version: number;
  createdBy: string | null;
  createdAt: string;
}

interface RelationRow {
  id: string;
  workspace_id: string;
  source_task_id: string;
  target_task_id: string;
  type: RelationType;
  version: number;
  created_by: string | null;
  created_at: string;
}

function rowToRelation(row: RelationRow): RelationRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    sourceTaskId: row.source_task_id,
    targetTaskId: row.target_task_id,
    type: row.type,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

/** 内部任务可见性判断（不依赖 task-store，避免循环 import） */
function loadVisibleTask(
  db: Database.Database,
  taskId: string,
  actorId: string,
): { row: TaskTableRow; project: ProjectRecord } | null {
  const row = db.prepare('SELECT * FROM task WHERE id = ?').get(taskId) as TaskTableRow | undefined;
  if (!row || row.archived_at !== null) return null;
  const project = getProjectById(db, row.project_id);
  if (!project || project.workspaceId !== row.workspace_id || project.status !== 'active') return null;
  if (!canReadProject(db, project, actorId)) return null;
  return { row, project };
}

function writeRelationActivity(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; actorId: string; kind: string; action: string; payload: Record<string, unknown>; now: string },
): void {
  if (input.kind !== 'audit_only') {
    db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
      randomUUID(), input.taskId, input.kind, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now,
    );
  }
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'task', input.taskId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, taskId: input.taskId }), input.now);
}

export function setTaskParent(
  db: Database.Database,
  input: { taskId: string; actorId: string; parentId: string | null; expectedVersion: number },
): TaskTableRow {
  return db.transaction(() => {
    const found = loadVisibleTask(db, input.taskId, input.actorId);
    if (!found) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, found.project, input.actorId)) throw new PermissionDeniedError('task.parent.forbidden');
    if (found.row.version !== input.expectedVersion) throw new VersionConflictError(input.taskId);

    const nextParent = input.parentId;
    if (nextParent !== null) {
      if (typeof nextParent !== 'string' || !nextParent.trim()) throw new ValidationError('invalid_parent_id');
      if (nextParent === input.taskId) throw new ValidationError('parent_self_reference');
      const parentFound = loadVisibleTask(db, nextParent, input.actorId);
      if (!parentFound) throw new TaskNotFoundError(nextParent);
      if (parentFound.row.workspace_id !== found.row.workspace_id) {
        throw new ValidationError('cross_workspace_relation_not_allowed');
      }

      // 沿父链向上追溯，若遇到当前 taskId 则成环
      let cursor: string | null = parentFound.row.parent_id;
      const visited = new Set<string>([nextParent]);
      while (cursor !== null) {
        if (cursor === input.taskId) throw new GuardRejectedError('parent_cycle_detected');
        if (visited.has(cursor)) break; // 历史脏数据环防御
        visited.add(cursor);
        const next = db.prepare('SELECT parent_id FROM task WHERE id = ?').get(cursor) as { parent_id: string | null } | undefined;
        cursor = next?.parent_id ?? null;
      }
    }

    const now = new Date().toISOString();
    const updated = db.prepare('UPDATE task SET parent_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?')
      .run(nextParent, now, input.taskId, input.expectedVersion);
    if (updated.changes !== 1) throw new VersionConflictError(input.taskId);

    writeRelationActivity(db, {
      workspaceId: found.row.workspace_id, taskId: input.taskId, actorId: input.actorId,
      kind: 'task.updated', action: 'task.parent_changed', now,
      payload: { before: { parentId: found.row.parent_id ?? null }, after: { parentId: nextParent } },
    });

    return db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow;
  })();
}

export function addTaskRelation(
  db: Database.Database,
  input: { taskId: string; actorId: string; targetTaskId: string; type?: RelationType },
): { relation: RelationRecord; created: boolean } {
  return db.transaction(() => {
    const source = loadVisibleTask(db, input.taskId, input.actorId);
    if (!source) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, source.project, input.actorId)) throw new PermissionDeniedError('relation.add.forbidden');

    const type = input.type ?? 'depends_on';
    if (type !== 'depends_on' && type !== 'relates_to') throw new ValidationError('invalid_relation_type');
    if (typeof input.targetTaskId !== 'string' || !input.targetTaskId.trim()) throw new ValidationError('invalid_target_task');
    const targetTaskId = input.targetTaskId.trim();
    if (targetTaskId === input.taskId) throw new ValidationError('relation_self_reference');

    const target = loadVisibleTask(db, targetTaskId, input.actorId);
    if (!target) throw new TaskNotFoundError(targetTaskId);
    if (target.row.workspace_id !== source.row.workspace_id) {
      throw new ValidationError('cross_workspace_relation_not_allowed');
    }

    if (type === 'depends_on') {
      // 新增边 source -> target（source 依赖 target）：若已有路径 target ⇝ source 则成环
      const queue: string[] = [targetTaskId];
      const visited = new Set<string>([targetTaskId]);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        const edges = db.prepare("SELECT target_task_id FROM relation WHERE workspace_id = ? AND source_task_id = ? AND type = 'depends_on'")
          .all(source.row.workspace_id, cur) as Array<{ target_task_id: string }>;
        for (const e of edges) {
          if (e.target_task_id === input.taskId) throw new GuardRejectedError('dependency_cycle_detected');
          if (!visited.has(e.target_task_id)) {
            visited.add(e.target_task_id);
            queue.push(e.target_task_id);
          }
        }
      }
    }

    const existing = db.prepare('SELECT * FROM relation WHERE source_task_id = ? AND target_task_id = ? AND type = ?')
      .get(input.taskId, targetTaskId, type) as RelationRow | undefined;
    if (existing) return { relation: rowToRelation(existing), created: false };

    const now = new Date().toISOString();
    const id = `rel_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    db.prepare(
      'INSERT INTO relation (id, workspace_id, source_task_id, target_task_id, type, version, created_by, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?)',
    ).run(id, source.row.workspace_id, input.taskId, targetTaskId, type, input.actorId, now);

    writeRelationActivity(db, {
      workspaceId: source.row.workspace_id, taskId: input.taskId, actorId: input.actorId,
      kind: 'audit_only', action: 'relation.created', now,
      payload: { relationId: id, sourceTaskId: input.taskId, targetTaskId, type },
    });
    return { relation: rowToRelation(db.prepare('SELECT * FROM relation WHERE id = ?').get(id) as RelationRow), created: true };
  })();
}

export function deleteTaskRelation(
  db: Database.Database,
  input: { taskId: string; relationId: string; actorId: string; expectedVersion: number },
): void {
  return db.transaction(() => {
    const rel = db.prepare('SELECT * FROM relation WHERE id = ? AND source_task_id = ?').get(input.relationId, input.taskId) as RelationRow | undefined;
    if (!rel) throw new RelationNotFoundError(input.relationId);
    const source = loadVisibleTask(db, input.taskId, input.actorId);
    if (!source) throw new TaskNotFoundError(input.taskId);
    if (!canEditProjectTasks(db, source.project, input.actorId)) throw new PermissionDeniedError('relation.remove.forbidden');
    if (rel.version !== input.expectedVersion) throw new VersionConflictError(input.relationId);

    db.prepare('DELETE FROM relation WHERE id = ?').run(rel.id);
    writeRelationActivity(db, {
      workspaceId: source.row.workspace_id, taskId: input.taskId, actorId: input.actorId,
      kind: 'audit_only', action: 'relation.deleted', now: new Date().toISOString(),
      payload: { relationId: rel.id, sourceTaskId: rel.source_task_id, targetTaskId: rel.target_task_id, type: rel.type },
    });
  })();
}

interface RelationItemView {
  relationId: string;
  relationVersion: number;
  type: RelationType;
  taskId: string;
  code: string | null;
  title: string;
  statusCategory: string;
  statusId: string;
  version: number;
}

function toItemView(rel: RelationRow, otherTaskId: string, visibleTask: TaskTableRow | null): RelationItemView | null {
  if (!visibleTask) return null;
  return {
    relationId: rel.id,
    relationVersion: rel.version,
    type: rel.type,
    taskId: visibleTask.id,
    code: visibleTask.code ?? null,
    title: visibleTask.title,
    statusCategory: visibleTask.status_category,
    statusId: visibleTask.status_id,
    version: visibleTask.version,
  };
}

export function getTaskRelationsView(
  db: Database.Database,
  input: { taskId: string; actorId: string },
): {
  dependencies: RelationItemView[];
  dependents: RelationItemView[];
  related: RelationItemView[];
  unmetDependencyCount: number;
  dependencyBlocked: boolean;
  hasHiddenDependencies: boolean;
} {
  const found = loadVisibleTask(db, input.taskId, input.actorId);
  if (!found) throw new TaskNotFoundError(input.taskId);

  const relRows = db.prepare('SELECT * FROM relation WHERE source_task_id = ? OR target_task_id = ? ORDER BY created_at ASC, id ASC')
    .all(input.taskId, input.taskId) as RelationRow[];

  const dependencies: RelationItemView[] = [];
  const dependents: RelationItemView[] = [];
  const related: RelationItemView[] = [];
  const relatedTaskIds = new Set<string>();
  let hiddenDeps = 0;

  for (const rel of relRows) {
    if (rel.type === 'depends_on') {
      if (rel.source_task_id === input.taskId) {
        const other = loadVisibleTask(db, rel.target_task_id, input.actorId);
        const item = toItemView(rel, rel.target_task_id, other?.row ?? null);
        if (item) dependencies.push(item);
        else hiddenDeps += 1;
      } else if (rel.target_task_id === input.taskId) {
        const other = loadVisibleTask(db, rel.source_task_id, input.actorId);
        const item = toItemView(rel, rel.source_task_id, other?.row ?? null);
        if (item) dependents.push(item);
      }
    } else if (rel.type === 'relates_to') {
      const otherId = rel.source_task_id === input.taskId ? rel.target_task_id : rel.source_task_id;
      if (relatedTaskIds.has(otherId)) continue;
      const other = loadVisibleTask(db, otherId, input.actorId);
      const item = toItemView(rel, otherId, other?.row ?? null);
      if (item) {
        related.push(item);
        relatedTaskIds.add(otherId);
      }
    }
  }

  const unmetDependencyCount = dependencies.filter((d) => d.statusCategory !== 'done').length;
  return {
    dependencies,
    dependents,
    related,
    unmetDependencyCount,
    dependencyBlocked: unmetDependencyCount > 0,
    hasHiddenDependencies: hiddenDeps > 0,
  };
}

export function listTaskChildren(
  db: Database.Database,
  input: { taskId: string; actorId: string },
): {
  items: Array<Record<string, unknown>>;
  summary: { totalCount: number; doneCount: number; completionRate: number | null };
} {
  const found = loadVisibleTask(db, input.taskId, input.actorId);
  if (!found) throw new TaskNotFoundError(input.taskId);

  const childRows = db.prepare('SELECT * FROM task WHERE parent_id = ? AND archived_at IS NULL ORDER BY created_at ASC, id ASC')
    .all(input.taskId) as TaskTableRow[];
  const visibleChildren: TaskTableRow[] = [];
  for (const r of childRows) {
    if (loadVisibleTask(db, r.id, input.actorId)) visibleChildren.push(r);
  }
  const doneCount = visibleChildren.filter((c) => c.status_category === 'done').length;
  const totalCount = visibleChildren.length;
  return {
    items: visibleChildren.map((c) => ({
      id: c.id, code: c.code, title: c.title, statusId: c.status_id, statusCategory: c.status_category,
      priority: c.priority, assigneeId: c.assignee_id, ownerId: c.owner_id, version: c.version, parentId: c.parent_id ?? null,
    })),
    summary: { totalCount, doneCount, completionRate: totalCount > 0 ? doneCount / totalCount : null },
  };
}
