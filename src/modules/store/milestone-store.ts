import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import {
  GuardRejectedError,
  MilestoneNotFoundError,
  PermissionDeniedError,
  ProjectNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import {
  canEditProjectTasks,
  canManageProject,
  canReadProject,
  getProjectById,
  getWorkspaceRole,
  type ProjectRecord,
} from './organization-store';
import type { TaskTableRow } from './sqlite-store';

export const MILESTONE_LIFECYCLES = ['not_started', 'active', 'pending_acceptance', 'achieved', 'canceled'] as const;
export type MilestoneLifecycle = (typeof MILESTONE_LIFECYCLES)[number];

const LIFECYCLE_TRANSITIONS: Record<MilestoneLifecycle, readonly MilestoneLifecycle[]> = {
  not_started: ['active', 'canceled'],
  active: ['pending_acceptance', 'achieved', 'canceled'],
  pending_acceptance: ['active', 'achieved', 'canceled'],
  achieved: ['active'],
  canceled: ['active'],
};

export interface MilestoneRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  goal: string;
  ownerId: string | null;
  targetDay: string | null;
  lifecycle: MilestoneLifecycle;
  acceptanceCriteria: string;
  acceptanceMode: 'manual' | 'auto';
  membershipMode: 'explicit';
  acceptanceVersion: number;
  acceptanceSnapshot: Record<string, unknown> | null;
  version: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface MilestoneSummary {
  totalCount: number;
  effectiveTotal: number;
  completedCount: number;
  completionRate: number | null;
  byCategory: Record<string, number>;
  overdueCount: number;
  unscheduledCount: number;
  unexemptedCanceledCount: number;
  remainingRequiredCount: number;
  estimatedCount: number;
  unestimatedCount: number;
  estimateSum: number | null;
}

export interface MilestoneHealth {
  level: 'normal' | 'risk' | 'overdue' | 'blocked';
  reasons: string[];
  isTargetOverdue: boolean;
}

interface MilestoneTableRow {
  id: string;
  workspace_id: string;
  project_id: string;
  title: string;
  goal: string;
  owner_id: string | null;
  target_day: string | null;
  lifecycle: MilestoneLifecycle;
  acceptance_criteria: string;
  acceptance_mode: 'manual' | 'auto';
  membership_mode: 'explicit';
  acceptance_version: number;
  acceptance_snapshot_json: string | null;
  version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  archived_at: string | null;
}

interface MemberJoinRow {
  task_id: string;
  relation_role: 'primary' | 'member';
  required: number;
  exempted: number;
  exempt_reason: string;
  title: string;
  code: string | null;
  status_category: string;
  due_day: string | null;
  estimate: number | null;
  version: number;
}

const CATEGORIES = ['todo', 'active', 'waiting', 'review', 'blocked', 'done', 'canceled'];

export function todayDayInShanghai(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Shanghai' });
}

function normalizeDay(value: string | null | undefined): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new ValidationError('invalid_targetDay');
  const day = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new ValidationError('invalid_targetDay');
  const parsed = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== day) {
    throw new ValidationError('invalid_targetDay');
  }
  return day;
}

function rowToRecord(row: MilestoneTableRow): MilestoneRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    title: row.title,
    goal: row.goal,
    ownerId: row.owner_id,
    targetDay: row.target_day,
    lifecycle: row.lifecycle,
    acceptanceCriteria: row.acceptance_criteria,
    acceptanceMode: row.acceptance_mode,
    membershipMode: row.membership_mode,
    acceptanceVersion: row.acceptance_version,
    acceptanceSnapshot: row.acceptance_snapshot_json ? (JSON.parse(row.acceptance_snapshot_json) as Record<string, unknown>) : null,
    version: row.version,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at,
  };
}

export function getMilestoneRecord(db: Database.Database, milestoneId: string): MilestoneRecord | null {
  const row = db.prepare('SELECT * FROM milestone WHERE id = ?').get(milestoneId) as MilestoneTableRow | undefined;
  return row ? rowToRecord(row) : null;
}

function writeMilestoneAudit(
  db: Database.Database,
  input: { workspaceId: string; milestoneId: string; actorId: string; action: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'milestone', input.milestoneId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, milestoneId: input.milestoneId, actorId: input.actorId }), input.now);
}

function loadReadableMilestoneRow(
  db: Database.Database,
  milestoneId: string,
  actorId: string,
): { row: MilestoneTableRow; project: ProjectRecord } {
  const row = db.prepare('SELECT * FROM milestone WHERE id = ?').get(milestoneId) as MilestoneTableRow | undefined;
  if (!row) throw new MilestoneNotFoundError(milestoneId);
  const project = getProjectById(db, row.project_id);
  if (!project || project.workspaceId !== row.workspace_id || project.status !== 'active' || !canReadProject(db, project, actorId)) {
    throw new MilestoneNotFoundError(milestoneId);
  }
  return { row, project };
}

function assertVersion(row: MilestoneTableRow, expectedVersion: number): void {
  if (row.version !== expectedVersion) throw new VersionConflictError(row.id);
}

function assertStructurePermission(db: Database.Database, row: MilestoneTableRow, project: ProjectRecord, actorId: string): void {
  if (canManageProject(db, project, actorId) || row.owner_id === actorId) return;
  throw new PermissionDeniedError('milestone.manage.forbidden');
}

function assertMemberPermission(db: Database.Database, row: MilestoneTableRow, project: ProjectRecord, actorId: string): void {
  if (canEditProjectTasks(db, project, actorId) || row.owner_id === actorId) return;
  throw new PermissionDeniedError('milestone.members.forbidden');
}

function assertMembershipMutable(row: MilestoneTableRow): void {
  if (row.archived_at !== null) throw new GuardRejectedError('milestone_archived');
  if (row.lifecycle === 'achieved') throw new GuardRejectedError('milestone_achieved_locked');
}

function assertOwnerPrincipal(db: Database.Database, workspaceId: string, ownerId: string | null): void {
  if (ownerId === null) return;
  if (typeof ownerId !== 'string' || !getWorkspaceRole(db, ownerId, workspaceId)) {
    throw new ValidationError('invalid_milestone_owner');
  }
}

function listMemberJoinRows(db: Database.Database, milestoneId: string): MemberJoinRow[] {
  return db.prepare(
    `SELECT mt.task_id, mt.relation_role, mt.required, mt.exempted, mt.exempt_reason,
            t.title, t.code, t.status_category, t.due_day, t.estimate, t.version
     FROM milestone_task mt JOIN task t ON t.id = mt.task_id
     WHERE mt.milestone_id = ? AND t.archived_at IS NULL
     ORDER BY mt.created_at ASC, mt.task_id ASC`,
  ).all(milestoneId) as MemberJoinRow[];
}

export function computeMilestoneSummary(db: Database.Database, milestoneId: string, todayDay = todayDayInShanghai()): MilestoneSummary {
  const rawRows = listMemberJoinRows(db, milestoneId);
  const seen = new Set<string>();
  const rows = rawRows.filter((r) => {
    if (seen.has(r.task_id)) return false;
    seen.add(r.task_id);
    return true;
  });
  const totalCount = rows.length;
  const effective = rows.filter((r) => !(r.status_category === 'canceled' && r.exempted === 1));
  const byCategory: Record<string, number> = {};
  for (const c of CATEGORIES) byCategory[c] = 0;

  let completedCount = 0;
  let overdueCount = 0;
  let unscheduledCount = 0;
  let unexemptedCanceledCount = 0;
  let remainingRequiredCount = 0;
  let estimatedCount = 0;
  let unestimatedCount = 0;
  let estimateSum = 0;

  for (const r of effective) {
    byCategory[r.status_category] = (byCategory[r.status_category] ?? 0) + 1;
    if (r.status_category === 'done') completedCount++;
    if (r.status_category === 'canceled') unexemptedCanceledCount++;
    const unfinished = r.status_category !== 'done' && r.status_category !== 'canceled';
    if (unfinished && r.due_day !== null && r.due_day < todayDay) overdueCount++;
    if (unfinished && (r.due_day === null || r.due_day === '')) unscheduledCount++;
    if (r.required === 1 && r.status_category !== 'done') remainingRequiredCount++;
    if (r.estimate === null) unestimatedCount++;
    else {
      estimatedCount++;
      estimateSum += r.estimate;
    }
  }

  const effectiveTotal = effective.length;
  return {
    totalCount,
    effectiveTotal,
    completedCount,
    completionRate: effectiveTotal > 0 ? completedCount / effectiveTotal : null,
    byCategory,
    overdueCount,
    unscheduledCount,
    unexemptedCanceledCount,
    remainingRequiredCount,
    estimatedCount,
    unestimatedCount,
    estimateSum: estimatedCount > 0 ? estimateSum : null,
  };
}

export function computeMilestoneHealth(
  record: Pick<MilestoneRecord, 'lifecycle' | 'targetDay'> & { archivedAt?: string | null },
  summary: MilestoneSummary,
  todayDay = todayDayInShanghai(),
): MilestoneHealth {
  const isTargetOverdue = record.targetDay !== null && record.targetDay < todayDay && record.lifecycle !== 'achieved' && record.lifecycle !== 'canceled';
  if (record.lifecycle === 'achieved' || record.lifecycle === 'canceled') {
    return { level: 'normal', reasons: [], isTargetOverdue };
  }
  if (summary.byCategory.blocked > 0) {
    return { level: 'blocked', reasons: [`blocked_tasks:${summary.byCategory.blocked}`], isTargetOverdue };
  }
  if (summary.overdueCount > 0 || isTargetOverdue) {
    const reasons: string[] = [];
    if (summary.overdueCount > 0) reasons.push(`overdue_tasks:${summary.overdueCount}`);
    if (isTargetOverdue) reasons.push('milestone_target_overdue');
    return { level: 'overdue', reasons, isTargetOverdue };
  }
  if (summary.unexemptedCanceledCount > 0) {
    return { level: 'risk', reasons: [`unexempted_canceled_tasks:${summary.unexemptedCanceledCount}`], isTargetOverdue };
  }
  if (record.targetDay !== null && summary.remainingRequiredCount > 0) {
    const diffDays = Math.round((Date.parse(`${record.targetDay}T00:00:00Z`) - Date.parse(`${todayDay}T00:00:00Z`)) / 86_400_000);
    if (diffDays >= 0 && diffDays <= 7) {
      return { level: 'risk', reasons: ['target_date_within_7_days'], isTargetOverdue };
    }
  }
  return { level: 'normal', reasons: [], isTargetOverdue };
}

function buildSnapshot(
  record: Pick<MilestoneRecord, 'acceptanceVersion' | 'acceptanceCriteria'>,
  summary: MilestoneSummary,
  rows: MemberJoinRow[],
  actorId: string,
  now: string,
): Record<string, unknown> {
  const taskVersions: Record<string, number> = {};
  for (const r of rows) taskVersions[r.task_id] = r.version;
  return {
    acceptanceVersion: record.acceptanceVersion,
    achievedAt: now,
    achievedBy: actorId,
    taskIds: rows.map((r) => r.task_id),
    taskVersions,
    summary,
    acceptanceCriteria: record.acceptanceCriteria,
  };
}

function persistMilestoneUpdate(
  db: Database.Database,
  row: MilestoneTableRow,
  patch: {
    title?: string; goal?: string; owner_id?: string | null; target_day?: string | null; lifecycle?: MilestoneLifecycle;
    acceptance_criteria?: string; acceptance_mode?: 'manual' | 'auto';
    acceptance_version?: number; acceptance_snapshot_json?: string | null; archived_at?: string | null;
  },
  now: string,
): MilestoneTableRow {
  const merged = {
    title: patch.title ?? row.title,
    goal: patch.goal ?? row.goal,
    owner_id: patch.owner_id !== undefined ? patch.owner_id : row.owner_id,
    target_day: patch.target_day !== undefined ? patch.target_day : row.target_day,
    lifecycle: patch.lifecycle ?? row.lifecycle,
    acceptance_criteria: patch.acceptance_criteria ?? row.acceptance_criteria,
    acceptance_mode: patch.acceptance_mode ?? row.acceptance_mode,
    acceptance_version: patch.acceptance_version ?? row.acceptance_version,
    acceptance_snapshot_json: patch.acceptance_snapshot_json !== undefined ? patch.acceptance_snapshot_json : row.acceptance_snapshot_json,
    archived_at: patch.archived_at !== undefined ? patch.archived_at : row.archived_at,
  };
  const res = db.prepare(
    `UPDATE milestone SET title = ?, goal = ?, owner_id = ?, target_day = ?, lifecycle = ?, acceptance_criteria = ?, acceptance_mode = ?, acceptance_version = ?, acceptance_snapshot_json = ?, archived_at = ?, version = version + 1, updated_at = ?
     WHERE id = ? AND version = ?`,
  ).run(
    merged.title, merged.goal, merged.owner_id, merged.target_day, merged.lifecycle, merged.acceptance_criteria, merged.acceptance_mode,
    merged.acceptance_version, merged.acceptance_snapshot_json, merged.archived_at, now, row.id, row.version,
  );
  if (res.changes !== 1) throw new VersionConflictError(row.id);
  return db.prepare('SELECT * FROM milestone WHERE id = ?').get(row.id) as MilestoneTableRow;
}

function linkTasksInternal(
  db: Database.Database,
  row: MilestoneTableRow,
  taskIds: string[],
  primary: boolean | undefined,
  now: string,
): void {
  const uniqueIds = [...new Set(taskIds)];
  for (const taskId of uniqueIds) {
    const t = db.prepare('SELECT id, project_id, workspace_id, archived_at FROM task WHERE id = ?').get(taskId) as
      | { id: string; project_id: string; workspace_id: string; archived_at: string | null }
      | undefined;
    if (!t || t.archived_at !== null || t.project_id !== row.project_id || t.workspace_id !== row.workspace_id) {
      throw new ValidationError(`task_not_in_project:${taskId}`);
    }
    if (primary === true) {
      db.prepare("UPDATE milestone_task SET relation_role = 'member', updated_at = ? WHERE task_id = ? AND relation_role = 'primary'").run(now, taskId);
      db.prepare(
        `INSERT INTO milestone_task (milestone_id, task_id, relation_role, required, exempted, exempt_reason, created_at, updated_at)
         VALUES (?, ?, 'primary', 1, 0, '', ?, ?)
         ON CONFLICT(milestone_id, task_id) DO UPDATE SET relation_role = 'primary', updated_at = excluded.updated_at`,
      ).run(row.id, taskId, now, now);
    } else {
      db.prepare(
        `INSERT OR IGNORE INTO milestone_task (milestone_id, task_id, relation_role, required, exempted, exempt_reason, created_at, updated_at)
         VALUES (?, ?, 'member', 1, 0, '', ?, ?)`,
      ).run(row.id, taskId, now, now);
    }
  }
}

function autoAchieveIfEligible(
  db: Database.Database,
  row: MilestoneTableRow,
  actorId: string,
  now: string,
  recordAction: string,
): MilestoneTableRow {
  if (row.acceptance_mode !== 'auto' || (row.lifecycle !== 'active' && row.lifecycle !== 'pending_acceptance')) return row;
  const summary = computeMilestoneSummary(db, row.id, now.slice(0, 10));
  if (summary.effectiveTotal === 0 || summary.remainingRequiredCount > 0) return row;
  const snapshot = buildSnapshot({ acceptanceVersion: row.acceptance_version, acceptanceCriteria: row.acceptance_criteria }, summary, listMemberJoinRows(db, row.id), actorId, now);
  const updated = persistMilestoneUpdate(db, row, { lifecycle: 'achieved', acceptance_snapshot_json: JSON.stringify(snapshot) }, now);
  writeMilestoneAudit(db, {
    workspaceId: updated.workspace_id, milestoneId: updated.id, actorId, action: recordAction, now,
    payload: { before: { lifecycle: row.lifecycle }, after: { lifecycle: 'achieved', auto: true }, snapshot },
  });
  return updated;
}

export function createMilestone(
  db: Database.Database,
  input: {
    workspaceId: string; projectId: string; actorId: string; title: string; goal?: string; targetDay?: string | null;
    ownerId?: string | null; acceptanceCriteria?: string; acceptanceMode?: 'manual' | 'auto'; taskIds?: string[];
  },
): MilestoneRecord {
  return db.transaction(() => {
    const project = getProjectById(db, input.projectId);
    if (!project || project.workspaceId !== input.workspaceId) throw new ProjectNotFoundError(input.projectId);
    if (!canReadProject(db, project, input.actorId)) throw new ProjectNotFoundError(input.projectId);
    if (!canEditProjectTasks(db, project, input.actorId)) throw new PermissionDeniedError('milestone.create.forbidden');

    const title = typeof input.title === 'string' ? input.title.trim() : '';
    if (!title) throw new ValidationError('milestone_title_required');
    const targetDay = normalizeDay(input.targetDay);
    const acceptanceMode = input.acceptanceMode ?? 'manual';
    if (acceptanceMode !== 'manual' && acceptanceMode !== 'auto') throw new ValidationError('invalid_acceptance_mode');
    const ownerId = input.ownerId === undefined ? input.actorId : input.ownerId;
    assertOwnerPrincipal(db, input.workspaceId, ownerId);

    const now = new Date().toISOString();
    const id = `ms_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    db.prepare(
      `INSERT INTO milestone (id, workspace_id, project_id, title, goal, owner_id, target_day, lifecycle, acceptance_criteria, acceptance_mode, membership_mode, acceptance_version, version, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'not_started', ?, ?, 'explicit', 1, 1, ?, ?, ?)`,
    ).run(id, input.workspaceId, input.projectId, title, input.goal ?? '', ownerId, targetDay, input.acceptanceCriteria ?? '', acceptanceMode, input.actorId, now, now);

    if (input.taskIds && input.taskIds.length > 0) {
      const row = db.prepare('SELECT * FROM milestone WHERE id = ?').get(id) as MilestoneTableRow;
      linkTasksInternal(db, row, input.taskIds, undefined, now);
    }
    const finalRow = db.prepare('SELECT * FROM milestone WHERE id = ?').get(id) as MilestoneTableRow;
    writeMilestoneAudit(db, {
      workspaceId: finalRow.workspace_id, milestoneId: id, actorId: input.actorId, action: 'milestone.created', now,
      payload: { after: { title, projectId: input.projectId, targetDay, acceptanceMode, taskIds: input.taskIds ?? [] } },
    });
    return rowToRecord(finalRow);
  })();
}

export function updateMilestone(
  db: Database.Database,
  input: {
    milestoneId: string; actorId: string; expectedVersion: number; title?: string; goal?: string; targetDay?: string | null;
    ownerId?: string | null; acceptanceCriteria?: string; acceptanceMode?: 'manual' | 'auto'; lifecycle?: MilestoneLifecycle;
  },
): MilestoneRecord {
  return db.transaction(() => {
    const { row, project } = loadReadableMilestoneRow(db, input.milestoneId, input.actorId);
    assertStructurePermission(db, row, project, input.actorId);
    assertVersion(row, input.expectedVersion);
    if (row.archived_at !== null) throw new GuardRejectedError('milestone_archived');

    const now = new Date().toISOString();
    const nextTitle = input.title === undefined ? row.title : input.title.trim();
    if (!nextTitle) throw new ValidationError('milestone_title_required');
    const nextTargetDay = input.targetDay === undefined ? row.target_day : normalizeDay(input.targetDay);
    if (input.ownerId !== undefined) assertOwnerPrincipal(db, row.workspace_id, input.ownerId);
    if (input.acceptanceMode !== undefined && input.acceptanceMode !== 'manual' && input.acceptanceMode !== 'auto') {
      throw new ValidationError('invalid_acceptance_mode');
    }

    const nextLifecycle = input.lifecycle ?? row.lifecycle;
    if (!(MILESTONE_LIFECYCLES as readonly string[]).includes(nextLifecycle)) throw new ValidationError('invalid_milestone_lifecycle');
    if (nextLifecycle !== row.lifecycle && !(LIFECYCLE_TRANSITIONS[row.lifecycle] ?? []).includes(nextLifecycle)) {
      throw new GuardRejectedError(`invalid_milestone_transition:${row.lifecycle}->${nextLifecycle}`);
    }

    let snapshotJson: string | null | undefined;
    let nextAcceptanceVersion: number | undefined;
    if (nextLifecycle === 'achieved' && row.lifecycle !== 'achieved') {
      const summary = computeMilestoneSummary(db, row.id, now.slice(0, 10));
      if (summary.remainingRequiredCount > 0) throw new GuardRejectedError('milestone_required_tasks_unfinished');
      snapshotJson = JSON.stringify(buildSnapshot({ acceptanceVersion: row.acceptance_version, acceptanceCriteria: input.acceptanceCriteria ?? row.acceptance_criteria }, summary, listMemberJoinRows(db, row.id), input.actorId, now));
    } else if (row.lifecycle === 'achieved' && nextLifecycle !== 'achieved') {
      nextAcceptanceVersion = row.acceptance_version + 1;
      snapshotJson = null;
    }

    const updated = persistMilestoneUpdate(db, row, {
      title: nextTitle,
      goal: input.goal,
      owner_id: input.ownerId,
      target_day: nextTargetDay,
      lifecycle: nextLifecycle,
      acceptance_criteria: input.acceptanceCriteria,
      acceptance_mode: input.acceptanceMode,
      ...(nextAcceptanceVersion !== undefined ? { acceptance_version: nextAcceptanceVersion } : {}),
      ...(snapshotJson !== undefined ? { acceptance_snapshot_json: snapshotJson } : {}),
    }, now);

    writeMilestoneAudit(db, {
      workspaceId: updated.workspace_id, milestoneId: updated.id, actorId: input.actorId,
      action: row.lifecycle === 'achieved' && nextLifecycle !== 'achieved' ? 'milestone.reopened' : nextLifecycle === 'achieved' && row.lifecycle !== 'achieved' ? 'milestone.achieved' : 'milestone.updated',
      now,
      payload: {
        before: { title: row.title, lifecycle: row.lifecycle, targetDay: row.target_day },
        after: { title: updated.title, lifecycle: updated.lifecycle, targetDay: updated.target_day },
      },
    });
    return rowToRecord(updated);
  })();
}

export function archiveMilestone(
  db: Database.Database,
  input: { milestoneId: string; actorId: string; expectedVersion: number },
): MilestoneRecord {
  return db.transaction(() => {
    const { row, project } = loadReadableMilestoneRow(db, input.milestoneId, input.actorId);
    assertStructurePermission(db, row, project, input.actorId);
    assertVersion(row, input.expectedVersion);
    if (row.archived_at !== null) return rowToRecord(row);
    const now = new Date().toISOString();
    const updated = persistMilestoneUpdate(db, row, { archived_at: now }, now);
    writeMilestoneAudit(db, {
      workspaceId: updated.workspace_id, milestoneId: updated.id, actorId: input.actorId, action: 'milestone.archived', now,
      payload: { archivedAt: now, tasksPreserved: true },
    });
    return rowToRecord(updated);
  })();
}

export function addTasksToMilestone(
  db: Database.Database,
  input: {
    milestoneId: string; actorId: string; expectedVersion: number; taskIds?: string[]; primary?: boolean;
    newTasks?: Array<{ title: string }>;
    quickTaskFactory?: (title: string) => string;
  },
): { record: MilestoneRecord; linkedTaskIds: string[] } {
  return db.transaction(() => {
    const { row, project } = loadReadableMilestoneRow(db, input.milestoneId, input.actorId);
    assertMemberPermission(db, row, project, input.actorId);
    assertVersion(row, input.expectedVersion);
    assertMembershipMutable(row);

    const now = new Date().toISOString();
    const linkedTaskIds: string[] = [...(input.taskIds ?? [])];
    if (input.newTasks && input.newTasks.length > 0) {
      if (!input.quickTaskFactory) throw new ValidationError('quick_task_factory_required');
      for (const nt of input.newTasks) {
        const id = input.quickTaskFactory(nt.title);
        linkedTaskIds.push(id);
      }
    }

    linkTasksInternal(db, row, linkedTaskIds, input.primary, now);

    const updatedRow = db.prepare('SELECT * FROM milestone WHERE id = ?').get(row.id) as MilestoneTableRow;
    let workingRow = updatedRow;
    if (row.lifecycle === 'not_started' && linkedTaskIds.length > 0) {
      workingRow = { ...updatedRow, lifecycle: 'active' };
    }
    const saved = persistMilestoneUpdate(db, updatedRow, { lifecycle: workingRow.lifecycle }, now);
    writeMilestoneAudit(db, {
      workspaceId: saved.workspace_id, milestoneId: saved.id, actorId: input.actorId, action: 'milestone.tasks_added', now,
      payload: { taskIds: linkedTaskIds, primary: Boolean(input.primary) },
    });
    const autoRow = autoAchieveIfEligible(db, saved, input.actorId, now, 'milestone.achieved');
    return { record: rowToRecord(autoRow), linkedTaskIds };
  })();
}

export function updateMilestoneTaskLink(
  db: Database.Database,
  input: {
    milestoneId: string; taskId: string; actorId: string; expectedVersion: number;
    primary?: boolean; required?: boolean; exempted?: boolean; exemptReason?: string;
  },
): MilestoneRecord {
  return db.transaction(() => {
    const { row, project } = loadReadableMilestoneRow(db, input.milestoneId, input.actorId);
    assertMemberPermission(db, row, project, input.actorId);
    assertVersion(row, input.expectedVersion);
    assertMembershipMutable(row);

    const link = db.prepare('SELECT * FROM milestone_task WHERE milestone_id = ? AND task_id = ?').get(row.id, input.taskId) as
      | { milestone_id: string; task_id: string; relation_role: string; required: number; exempted: number; exempt_reason: string }
      | undefined;
    if (!link) throw new ValidationError(`task_not_linked_to_milestone:${input.taskId}`);

    const nextRequired = input.required === undefined ? link.required : (input.required ? 1 : 0);
    const nextExempted = input.exempted === undefined ? link.exempted : (input.exempted ? 1 : 0);
    const nextReason = input.exemptReason !== undefined ? String(input.exemptReason).trim() : link.exempt_reason;
    if (nextExempted === 1 && !nextReason) throw new ValidationError('exempt_reason_required');

    const now = new Date().toISOString();
    let relationRole = link.relation_role;
    if (input.primary === true) {
      db.prepare("UPDATE milestone_task SET relation_role = 'member', updated_at = ? WHERE task_id = ? AND relation_role = 'primary'").run(now, input.taskId);
      relationRole = 'primary';
    } else if (input.primary === false) {
      relationRole = 'member';
    }

    db.prepare(
      'UPDATE milestone_task SET relation_role = ?, required = ?, exempted = ?, exempt_reason = ?, updated_at = ? WHERE milestone_id = ? AND task_id = ?',
    ).run(relationRole, nextRequired, nextExempted, nextExempted ? nextReason : (input.exempted === false ? '' : nextReason), now, row.id, input.taskId);

    const saved = persistMilestoneUpdate(db, row, {}, now);
    writeMilestoneAudit(db, {
      workspaceId: saved.workspace_id, milestoneId: saved.id, actorId: input.actorId, action: 'milestone.task_link.updated', now,
      payload: { taskId: input.taskId, before: link, after: { relation_role: relationRole, required: nextRequired, exempted: nextExempted, exempt_reason: nextReason } },
    });
    return rowToRecord(autoAchieveIfEligible(db, saved, input.actorId, now, 'milestone.achieved'));
  })();
}

export function removeTaskFromMilestone(
  db: Database.Database,
  input: { milestoneId: string; taskId: string; actorId: string; expectedVersion: number },
): MilestoneRecord {
  return db.transaction(() => {
    const { row, project } = loadReadableMilestoneRow(db, input.milestoneId, input.actorId);
    assertMemberPermission(db, row, project, input.actorId);
    assertVersion(row, input.expectedVersion);
    assertMembershipMutable(row);

    db.prepare('DELETE FROM milestone_task WHERE milestone_id = ? AND task_id = ?').run(row.id, input.taskId);
    const now = new Date().toISOString();
    const saved = persistMilestoneUpdate(db, row, {}, now);
    writeMilestoneAudit(db, {
      workspaceId: saved.workspace_id, milestoneId: saved.id, actorId: input.actorId, action: 'milestone.tasks_removed', now,
      payload: { removedTaskIds: [input.taskId], taskDeleted: false },
    });
    return rowToRecord(autoAchieveIfEligible(db, saved, input.actorId, now, 'milestone.achieved'));
  })();
}

export function listVisibleMilestones(
  db: Database.Database,
  opts: { workspaceId: string; actorId: string; projectId?: string; includeArchived?: boolean },
): MilestoneRecord[] {
  const clauses = ['workspace_id = ?'];
  const params: unknown[] = [opts.workspaceId];
  if (opts.projectId) {
    clauses.push('project_id = ?');
    params.push(opts.projectId);
  }
  if (!opts.includeArchived) clauses.push('archived_at IS NULL');
  const rows = db.prepare(`SELECT * FROM milestone WHERE ${clauses.join(' AND ')} ORDER BY created_at ASC, id ASC`).all(...params) as MilestoneTableRow[];
  const projectCache = new Map<string, ProjectRecord | null>();
  return rows
    .filter((row) => {
      let project = projectCache.get(row.project_id);
      if (project === undefined) {
        project = getProjectById(db, row.project_id);
        projectCache.set(row.project_id, project);
      }
      return Boolean(project && project.workspaceId === row.workspace_id && project.status === 'active' && canReadProject(db, project, opts.actorId));
    })
    .map(rowToRecord);
}

export function listMilestoneTasks(db: Database.Database, milestoneId: string, opts?: { category?: string }): TaskTableRow[] {
  const rows = db.prepare(
    `SELECT t.* FROM milestone_task mt JOIN task t ON t.id = mt.task_id
     WHERE mt.milestone_id = ? AND t.archived_at IS NULL
     ORDER BY t.code ASC, t.id ASC`,
  ).all(milestoneId) as TaskTableRow[];
  if (opts?.category) return rows.filter((r) => r.status_category === opts.category);
  return rows;
}

export function listTaskMilestoneLinks(db: Database.Database, milestoneId: string): Array<{ taskId: string; relationRole: string; required: boolean; exempted: boolean; exemptReason: string }> {
  const rows = db.prepare('SELECT task_id, relation_role, required, exempted, exempt_reason FROM milestone_task WHERE milestone_id = ?').all(milestoneId) as Array<{ task_id: string; relation_role: string; required: number; exempted: number; exempt_reason: string }>;
  return rows.map((r) => ({ taskId: r.task_id, relationRole: r.relation_role, required: r.required === 1, exempted: r.exempted === 1, exemptReason: r.exempt_reason }));
}

/** 在任务状态迁移事务内调用：检查该任务所属 auto 里程碑是否满足自动达成条件 */
export function refreshAutoMilestonesAfterTaskChange(db: Database.Database, taskId: string, now: string): void {
  const milestones = db.prepare(
    `SELECT m.* FROM milestone m JOIN milestone_task mt ON mt.milestone_id = m.id
     WHERE mt.task_id = ? AND m.acceptance_mode = 'auto' AND m.lifecycle IN ('active', 'pending_acceptance') AND m.archived_at IS NULL`,
  ).all(taskId) as MilestoneTableRow[];
  for (const row of milestones) {
    autoAchieveIfEligible(db, row, 'system:auto-achievement', now, 'milestone.achieved');
  }
}
