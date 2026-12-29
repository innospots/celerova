import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import {
  GuardRejectedError,
  PermissionDeniedError,
  ReviewNotFoundError,
  TaskNotFoundError,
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
import { emitNotification } from './notification-store';
import { getVisibleTaskContext } from './task-store';
import { transitionTaskInTransaction, type TaskTableRow } from './sqlite-store';

export type ReviewStatus = 'pending' | 'approved' | 'changes_requested' | 'withdrawn';
export type ReviewDecision = 'approved' | 'changes_requested' | 'withdrawn';

export interface ArtifactRecord {
  id: string;
  workspaceId: string;
  taskId: string;
  artifactVersion: number;
  title: string;
  summary: string;
  links: string[];
  runId: string | null;
  submittedBy: string;
  createdAt: string;
}

export interface ReviewRecord {
  id: string;
  workspaceId: string;
  taskId: string;
  artifactId: string;
  artifactVersion: number;
  runId: string | null;
  criteria: string;
  reviewerId: string | null;
  status: ReviewStatus;
  decision: 'approved' | 'changes_requested' | null;
  reviewNote: string;
  decidedBy: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  decidedAt: string | null;
  version: number;
}

interface ArtifactRow {
  id: string;
  workspace_id: string;
  task_id: string;
  artifact_version: number;
  title: string;
  summary: string;
  links_json: string;
  run_id: string | null;
  submitted_by: string;
  created_at: string;
}

interface ReviewRow {
  id: string;
  workspace_id: string;
  task_id: string;
  artifact_id: string;
  artifact_version: number;
  run_id: string | null;
  criteria: string;
  reviewer_id: string | null;
  status: ReviewStatus;
  decision: 'approved' | 'changes_requested' | null;
  review_note: string;
  decided_by: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  decided_at: string | null;
  version: number;
}

type SchemeForType = (typeId: string) => StatusSchemeDefinition;

function rowToArtifact(row: ArtifactRow): ArtifactRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    artifactVersion: row.artifact_version,
    title: row.title,
    summary: row.summary,
    links: JSON.parse(row.links_json || '[]') as string[],
    runId: row.run_id,
    submittedBy: row.submitted_by,
    createdAt: row.created_at,
  };
}

function rowToReview(row: ReviewRow): ReviewRecord {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    artifactId: row.artifact_id,
    artifactVersion: row.artifact_version,
    runId: row.run_id,
    criteria: row.criteria,
    reviewerId: row.reviewer_id,
    status: row.status,
    decision: row.decision,
    reviewNote: row.review_note,
    decidedBy: row.decided_by,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at,
    version: row.version,
  };
}

export function artifactToApi(a: ArtifactRecord): Record<string, unknown> {
  return {
    id: a.id, taskId: a.taskId, artifactVersion: a.artifactVersion, title: a.title,
    summary: a.summary, links: a.links, runId: a.runId, submittedBy: a.submittedBy, createdAt: a.createdAt,
  };
}

export function reviewToApi(r: ReviewRecord): Record<string, unknown> {
  return {
    id: r.id, taskId: r.taskId, artifactId: r.artifactId, artifactVersion: r.artifactVersion,
    runId: r.runId, criteria: r.criteria, reviewerId: r.reviewerId, status: r.status, decision: r.decision,
    reviewNote: r.reviewNote, decidedBy: r.decidedBy, createdBy: r.createdBy,
    createdAt: r.createdAt, updatedAt: r.updatedAt, decidedAt: r.decidedAt, version: r.version,
  };
}

export function findStatusPath(
  scheme: StatusSchemeDefinition,
  fromStatusId: string,
  targetStatusId: string,
): string[] | null {
  if (fromStatusId === targetStatusId) return [];
  if (!scheme.statuses.some((s) => s.id === fromStatusId) || !scheme.statuses.some((s) => s.id === targetStatusId && s.enabled !== false)) {
    return null;
  }
  const queue: Array<{ id: string; path: string[] }> = [{ id: fromStatusId, path: [] }];
  const visited = new Set<string>([fromStatusId]);
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const t of scheme.transitions) {
      if (t.from !== cur.id || t.enabled === false) continue;
      const targetStatus = scheme.statuses.find((s) => s.id === t.to);
      if (!targetStatus || targetStatus.enabled === false || visited.has(t.to)) continue;
      const nextPath = [...cur.path, t.to];
      if (t.to === targetStatusId) return nextPath;
      visited.add(t.to);
      queue.push({ id: t.to, path: nextPath });
    }
  }
  return null;
}

function requireReadableTaskRow(db: Database.Database, taskId: string, actorId: string, workspaceId: string): { row: TaskTableRow; project: ProjectRecord } {
  const found = getVisibleTaskContext(db, taskId, actorId);
  if (!found || found.row.workspace_id !== workspaceId) throw new TaskNotFoundError(taskId);
  return { row: found.row, project: found.project };
}

function assertCanContribute(db: Database.Database, project: ProjectRecord, row: TaskTableRow, actorId: string): void {
  if (canEditProjectTasks(db, project, actorId) || row.owner_id === actorId || row.assignee_id === actorId) return;
  throw new PermissionDeniedError('artifact.contribute.forbidden');
}

function normalizeLinks(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new ValidationError('invalid_artifact_link');
  return value.map((item) => {
    if (typeof item !== 'string' || !item.trim()) throw new ValidationError('invalid_artifact_link');
    const url = item.trim();
    if (!/^https?:\/\//i.test(url) && !(url.startsWith('/') && !url.startsWith('//'))) {
      throw new ValidationError('invalid_artifact_link');
    }
    return url;
  });
}

function writeReviewActivity(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; actorId: string; activityKind: string; action: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare('INSERT INTO activity (id, task_id, kind, payload_json, created_at) VALUES (?, ?, ?, ?, ?)').run(
    randomUUID(), input.taskId, input.activityKind, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now,
  );
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'review', input.taskId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, taskId: input.taskId }), input.now);
}

function stepTaskAlongPath(
  db: Database.Database,
  taskId: string,
  path: string[],
  scheme: StatusSchemeDefinition,
  actorId: string,
): void {
  for (const statusId of path) {
    const cur = db.prepare('SELECT version FROM task WHERE id = ?').get(taskId) as { version: number };
    transitionTaskInTransaction(db, {
      taskId, toStatusId: statusId, expectedVersion: cur.version, actorId,
      actorPermissions: new Set(['task.read', 'task.move']), scheme, skipReviewGuard: true,
    });
  }
}

function findPathToCategory(scheme: StatusSchemeDefinition, fromStatusId: string, category: string): string[] | null {
  const candidates = scheme.statuses.filter((s) => s.enabled !== false && s.category === category);
  for (const target of candidates) {
    const p = findStatusPath(scheme, fromStatusId, target.id);
    if (p !== null) return p;
  }
  return null;
}

function insertArtifactInternal(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; actorId: string; title?: string; summary?: string; links?: unknown; runId?: string | null; submittedByOverride?: string; nowIso?: string },
  row: TaskTableRow,
): ArtifactRecord {
  const title = input.title !== undefined && String(input.title).trim() ? String(input.title).trim() : row.title;
  if (title.length > 200) throw new ValidationError('artifact_title_too_long');
  const summary = input.summary === undefined ? '' : String(input.summary);
  const links = normalizeLinks(input.links);
  const runId = input.runId === undefined || input.runId === null ? null : String(input.runId);
  if (runId !== null) {
    const linkedRun = db.prepare('SELECT task_id FROM run WHERE id = ?').get(runId) as { task_id: string } | undefined;
    if (!linkedRun || linkedRun.task_id !== input.taskId) throw new ValidationError('invalid_run_id');
  }

  const maxRow = db.prepare('SELECT COALESCE(MAX(artifact_version), 0) AS m FROM artifact WHERE task_id = ?').get(input.taskId) as { m: number };
  const version = Number(maxRow.m) + 1;
  const now = input.nowIso ?? new Date().toISOString();
  const id = `art_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

  // 若存在旧 pending 审核单，重交新版本自动撤回旧待审（锁定旧版本，不能混审）
  const pendingRows = db.prepare("SELECT id FROM review WHERE task_id = ? AND status = 'pending'").all(input.taskId) as Array<{ id: string }>;
  for (const p of pendingRows) {
    db.prepare(
      "UPDATE review SET status = 'withdrawn', decision = NULL, decided_by = NULL, decided_at = ?, updated_at = ?, version = version + 1, review_note = CASE WHEN review_note = '' THEN '交付版本已更新，撤回重审' ELSE review_note || '（交付版本更新撤回）' END WHERE id = ? AND status = 'pending'",
    ).run(now, now, p.id);
  }

  db.prepare(
    'INSERT INTO artifact (id, workspace_id, task_id, artifact_version, title, summary, links_json, run_id, submitted_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(id, input.workspaceId, input.taskId, version, title, summary, JSON.stringify(links), runId, input.submittedByOverride ?? input.actorId, now);

  writeReviewActivity(db, {
    workspaceId: input.workspaceId, taskId: input.taskId, actorId: input.actorId,
    activityKind: 'artifact.submitted', action: 'artifact.submitted', now,
    payload: { artifactId: id, artifactVersion: version, title, autoWithdrawnReviewIds: pendingRows.map((p) => p.id) },
  });

  return rowToArtifact(db.prepare('SELECT * FROM artifact WHERE id = ?').get(id) as ArtifactRow);
}

function submitReviewInternal(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; actorId: string; artifactId?: string; reviewerId?: string; criteria?: string; schemeForType: SchemeForType; nowIso?: string },
  row: TaskTableRow,
  project: ProjectRecord,
): ReviewRecord {
  let artifactRow: ArtifactRow | undefined;
  if (input.artifactId !== undefined) {
    artifactRow = db.prepare('SELECT * FROM artifact WHERE id = ? AND task_id = ? AND workspace_id = ?')
      .get(input.artifactId, input.taskId, input.workspaceId) as ArtifactRow | undefined;
    if (!artifactRow) throw new ValidationError('invalid_artifact');
  } else {
    artifactRow = db.prepare('SELECT * FROM artifact WHERE task_id = ? ORDER BY artifact_version DESC LIMIT 1').get(input.taskId) as ArtifactRow | undefined;
    if (!artifactRow) throw new ValidationError('artifact_required');
  }

  const existingPending = db.prepare("SELECT id FROM review WHERE task_id = ? AND status = 'pending'").get(input.taskId);
  if (existingPending) throw new GuardRejectedError('review_already_pending');

  if (input.reviewerId !== undefined && input.reviewerId !== null && input.reviewerId !== '') {
    if (!getWorkspaceRole(db, input.reviewerId, input.workspaceId) || !canReadProject(db, project, input.reviewerId)) {
      throw new ValidationError('invalid_reviewer');
    }
    if (input.reviewerId === artifactRow.submitted_by) throw new ValidationError('reviewer_cannot_be_submitter');
  }

  const reviewerId = input.reviewerId ? input.reviewerId : null;
  const criteria = input.criteria === undefined ? '' : String(input.criteria);
  const now = input.nowIso ?? new Date().toISOString();
  const id = `rev_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  try {
    db.prepare(
      `INSERT INTO review (id, workspace_id, task_id, artifact_id, artifact_version, run_id, criteria, reviewer_id, status, created_by, created_at, updated_at, version)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, 1)`,
    ).run(id, input.workspaceId, input.taskId, artifactRow.id, artifactRow.artifact_version, artifactRow.run_id, criteria, reviewerId, input.actorId, now, now);
  } catch (err) {
    if (err instanceof Error && /UNIQUE constraint failed/i.test(err.message)) throw new GuardRejectedError('review_already_pending');
    throw err;
  }

  writeReviewActivity(db, {
    workspaceId: input.workspaceId, taskId: input.taskId, actorId: input.actorId,
    activityKind: 'review.submitted', action: 'review.submitted', now,
    payload: { reviewId: id, artifactId: artifactRow.id, artifactVersion: artifactRow.artifact_version, reviewerId },
  });

  const notifyTarget = reviewerId ?? row.owner_id;
  if (notifyTarget && notifyTarget !== input.actorId) {
    emitNotification(db, {
      workspaceId: input.workspaceId, recipientId: notifyTarget, kind: 'review',
      title: `交付待审核：${row.title}`, body: `交付版本 v${artifactRow.artifact_version}：${criteria}`.slice(0, 300),
      taskId: input.taskId, actorId: input.actorId, dedupeKey: `review-assign:${id}`, nowIso: now,
    });
  }

  // 任务业务状态联动推进到 review 类别（走合法状态迁移边）
  const scheme = input.schemeForType(row.type_id);
  if (row.status_category !== 'review') {
    const reviewTarget = scheme.statuses.find((s) => s.enabled !== false && s.category === 'review');
    if (reviewTarget) {
      const path = findStatusPath(scheme, row.status_id, reviewTarget.id);
      if (path && path.length > 0) stepTaskAlongPath(db, input.taskId, path, scheme, input.actorId);
    }
  }

  return rowToReview(db.prepare('SELECT * FROM review WHERE id = ?').get(id) as ReviewRow);
}

export function createArtifactVersion(
  db: Database.Database,
  input: {
    workspaceId: string; taskId: string; actorId: string; title?: string; summary?: string; links?: unknown; runId?: string | null;
    submitForReview?: boolean; reviewerId?: string; criteria?: string; schemeForType: SchemeForType;
    submittedByOverride?: string; nowIso?: string;
  },
): { artifact: ArtifactRecord; review: ReviewRecord | null; row: TaskTableRow } {
  return db.transaction(() => {
    const { row, project } = requireReadableTaskRow(db, input.taskId, input.actorId, input.workspaceId);
    assertCanContribute(db, project, row, input.actorId);
    const artifact = insertArtifactInternal(db, input, row);
    let review: ReviewRecord | null = null;
    if (input.submitForReview) {
      review = submitReviewInternal(db, input, row, project);
    }
    const freshRow = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow;
    return { artifact, review, row: freshRow };
  })();
}

export function submitReview(
  db: Database.Database,
  input: { workspaceId: string; taskId: string; actorId: string; artifactId?: string; reviewerId?: string; criteria?: string; schemeForType: SchemeForType },
): { review: ReviewRecord; artifact: ArtifactRecord; row: TaskTableRow } {
  return db.transaction(() => {
    const { row, project } = requireReadableTaskRow(db, input.taskId, input.actorId, input.workspaceId);
    assertCanContribute(db, project, row, input.actorId);
    const review = submitReviewInternal(db, input, row, project);
    const artifact = rowToArtifact(db.prepare('SELECT * FROM artifact WHERE id = ?').get(review.artifactId) as ArtifactRow);
    const freshRow = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow;
    return { review, artifact, row: freshRow };
  })();
}

export function listArtifactsForTask(db: Database.Database, input: { taskId: string; actorId: string }): ArtifactRecord[] {
  const found = getVisibleTaskContext(db, input.taskId, input.actorId);
  if (!found) throw new TaskNotFoundError(input.taskId);
  const rows = db.prepare('SELECT * FROM artifact WHERE task_id = ? ORDER BY artifact_version DESC, created_at DESC').all(input.taskId) as ArtifactRow[];
  return rows.map(rowToArtifact);
}

export function listReviewsWithArtifacts(
  db: Database.Database,
  input: { taskId: string; actorId: string },
): Array<{ review: ReviewRecord; artifact: ArtifactRecord | null }> {
  const found = getVisibleTaskContext(db, input.taskId, input.actorId);
  if (!found) throw new TaskNotFoundError(input.taskId);
  const rows = db.prepare('SELECT * FROM review WHERE task_id = ? ORDER BY created_at DESC, rowid DESC').all(input.taskId) as ReviewRow[];
  const getArt = db.prepare('SELECT * FROM artifact WHERE id = ?');
  return rows.map((r) => {
    const artRow = getArt.get(r.artifact_id) as ArtifactRow | undefined;
    return { review: rowToReview(r), artifact: artRow ? rowToArtifact(artRow) : null };
  });
}

export function decideReview(
  db: Database.Database,
  input: {
    workspaceId: string; taskId: string; reviewId: string; actorId: string; decision: ReviewDecision;
    reviewNote?: string; expectedVersion: number; schemeForType: SchemeForType;
  },
): { review: ReviewRecord; artifact: ArtifactRecord; row: TaskTableRow } {
  return db.transaction(() => {
    if (!['approved', 'changes_requested', 'withdrawn'].includes(input.decision)) {
      throw new ValidationError('invalid_review_decision');
    }
    const { row, project } = requireReadableTaskRow(db, input.taskId, input.actorId, input.workspaceId);
    const reviewRow = db.prepare('SELECT * FROM review WHERE id = ?').get(input.reviewId) as ReviewRow | undefined;
    if (!reviewRow || reviewRow.task_id !== input.taskId || reviewRow.workspace_id !== input.workspaceId) {
      throw new ReviewNotFoundError(input.reviewId);
    }
    if (reviewRow.status !== 'pending') throw new GuardRejectedError('review_already_decided');

    const artifactRow = db.prepare('SELECT * FROM artifact WHERE id = ?').get(reviewRow.artifact_id) as ArtifactRow | undefined;
    if (!artifactRow) throw new ValidationError('invalid_artifact');
    const artifact = rowToArtifact(artifactRow);

    const now = new Date().toISOString();
    let nextStatus: ReviewStatus;
    let nextDecision: 'approved' | 'changes_requested' | null = null;

    if (input.decision === 'withdrawn') {
      if (reviewRow.created_by !== input.actorId && !canManageProject(db, project, input.actorId)) {
        throw new PermissionDeniedError('review.withdraw.forbidden');
      }
      nextStatus = 'withdrawn';
    } else {
      const principal = db.prepare('SELECT kind FROM principal WHERE id = ?').get(input.actorId) as { kind: string } | undefined;
      if (!principal || principal.kind === 'bot') throw new PermissionDeniedError('human_review_required');
      if (reviewRow.version !== input.expectedVersion) throw new VersionConflictError(input.reviewId);

      if (reviewRow.reviewer_id !== null) {
        if (input.actorId !== reviewRow.reviewer_id) throw new PermissionDeniedError('not_assigned_reviewer');
        if (input.actorId === artifact.submittedBy) throw new PermissionDeniedError('self_review_forbidden');
      } else {
        if (!canEditProjectTasks(db, project, input.actorId)) throw new PermissionDeniedError('review_forbidden');
        if (input.actorId === artifact.submittedBy) throw new PermissionDeniedError('self_review_forbidden');
      }

      if (input.decision === 'changes_requested' && String(input.reviewNote ?? '').trim() === '') {
        throw new ValidationError('review_note_required');
      }

      const scheme = input.schemeForType(row.type_id);
      if (input.decision === 'approved') {
        nextStatus = 'approved';
        nextDecision = 'approved';
        if (row.status_category !== 'done') {
          const doneTarget = scheme.statuses.find((s) => s.enabled !== false && s.category === 'done');
          const path = doneTarget ? findStatusPath(scheme, row.status_id, doneTarget.id) : null;
          if (!path) throw new GuardRejectedError('no_transition_to_done');
          // 先确认状态可迁移再落审核决定（同一事务回滚保证一致性）
          stepTaskAlongPath(db, input.taskId, path, scheme, input.actorId);
        }
      } else {
        nextStatus = 'changes_requested';
        nextDecision = 'changes_requested';
        if (row.status_category !== 'active') {
          const path = findPathToCategory(scheme, row.status_id, 'active') ?? findPathToCategory(scheme, row.status_id, 'todo');
          if (path && path.length > 0) stepTaskAlongPath(db, input.taskId, path, scheme, input.actorId);
        }
      }
    }

    const note = String(input.reviewNote ?? '').trim();
    const updated = db.prepare(
      'UPDATE review SET status = ?, decision = ?, review_note = ?, decided_by = ?, decided_at = ?, updated_at = ?, version = version + 1 WHERE id = ? AND version = ?',
    ).run(nextStatus, nextDecision, input.decision === 'withdrawn' ? reviewRow.review_note : note, input.actorId, now, now, reviewRow.id, reviewRow.version);
    if (updated.changes !== 1) throw new VersionConflictError(reviewRow.id);

    const action = input.decision === 'approved' ? 'review.approved' : input.decision === 'changes_requested' ? 'review.rejected' : 'review.withdrawn';
    writeReviewActivity(db, {
      workspaceId: input.workspaceId, taskId: input.taskId, actorId: input.actorId,
      activityKind: 'review.decided', action, now,
      payload: { reviewId: reviewRow.id, decision: input.decision, artifactVersion: reviewRow.artifact_version, reviewNote: note },
    });

    if (input.decision !== 'withdrawn' && artifact.submittedBy !== input.actorId) {
      emitNotification(db, {
        workspaceId: input.workspaceId, recipientId: artifact.submittedBy, kind: 'feedback',
        title: input.decision === 'approved' ? `交付审核已通过：${row.title}` : `交付被退回修改：${row.title}`,
        body: note || `交付版本 v${reviewRow.artifact_version}`,
        taskId: input.taskId, actorId: input.actorId, dedupeKey: `review-result:${reviewRow.id}`, nowIso: now,
      });
    }

    const linkedRunId = reviewRow.run_id ?? artifact.runId;
    if (linkedRunId) {
      const linkedRun = db.prepare('SELECT id, attempt, triggered_by FROM run WHERE id = ?').get(linkedRunId) as
        | { id: string; attempt: number; triggered_by: string | null }
        | undefined;
      if (linkedRun) {
        const reviewEventMessage = input.decision === 'approved'
          ? `审核通过：交付 v${reviewRow.artifact_version} 已通过，任务已完成`
          : input.decision === 'changes_requested'
            ? `审核退回：交付 v${reviewRow.artifact_version} 需修改${note ? '：' + note : ''}`
            : `送审已撤回：交付 v${reviewRow.artifact_version}`;
        db.prepare(
          `INSERT OR IGNORE INTO run_event (id, run_id, attempt, event_id, type, level, message, payload_json, is_stale, created_at)
           VALUES (?, ?, ?, ?, 'review', ?, ?, ?, 0, ?)`,
        ).run(
          `rev_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
          linkedRun.id,
          linkedRun.attempt,
          `review-result-${reviewRow.id}`,
          input.decision === 'changes_requested' ? 'warning' : 'info',
          reviewEventMessage,
          JSON.stringify({ reviewId: reviewRow.id, decision: input.decision, artifactVersion: reviewRow.artifact_version }),
          now,
        );

        if (input.decision !== 'withdrawn') {
          let humanRecipient: string | null = null;
          for (const candidate of [linkedRun.triggered_by, row.owner_id]) {
            if (!candidate || candidate === input.actorId) continue;
            const p = db.prepare("SELECT id FROM principal WHERE id = ? AND kind = 'user' AND status = 'active'").get(candidate) as { id: string } | undefined;
            if (p) { humanRecipient = p.id; break; }
          }
          if (humanRecipient) {
            emitNotification(db, {
              workspaceId: input.workspaceId, recipientId: humanRecipient, kind: 'feedback',
              title: input.decision === 'approved' ? `Bot 交付审核通过：${row.title}` : `Bot 交付被退回修改：${row.title}`,
              body: note || `交付版本 v${reviewRow.artifact_version}`,
              taskId: input.taskId, actorId: input.actorId,
              dedupeKey: `review-result-run:${reviewRow.id}`, skipSelf: false, nowIso: now,
            });
          }
        }
      }
    }

    const freshReview = rowToReview(db.prepare('SELECT * FROM review WHERE id = ?').get(reviewRow.id) as ReviewRow);
    const freshRow = db.prepare('SELECT * FROM task WHERE id = ?').get(input.taskId) as TaskTableRow;
    return { review: freshReview, artifact, row: freshRow };
  })();
}
