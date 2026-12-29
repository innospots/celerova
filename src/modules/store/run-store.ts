import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import type { StatusSchemeDefinition } from '@celerova/task-core';

import {
  GuardRejectedError,
  PermissionDeniedError,
  RunNotFoundError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from './errors';
import { canEditProjectTasks, canReadProject, listVisibleProjects } from './organization-store';
import { emitNotification } from './notification-store';
import { getAgentProfileRow, listAgentProfiles } from './agent-profile-store';
import { createArtifactVersion, type ArtifactRecord, type ReviewRecord } from './review-store';
import { buildBotTaskFields, type BotTaskFields } from './bot-context-store';
import type { TaskTableRow } from './sqlite-store';
import { getVisibleTaskContext } from './task-store';

export const RUN_STATUSES = [
  'queued', 'running', 'waiting_input', 'waiting_approval', 'paused',
  'succeeded', 'failed', 'canceled', 'lost',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number];

export const ACTIVE_RUN_STATUSES: readonly string[] = ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'];
export const TERMINAL_RUN_STATUSES: readonly string[] = ['succeeded', 'failed', 'canceled', 'lost'];

const REPORTABLE_STATUSES = ['running', 'waiting_input', 'waiting_approval', 'paused', 'succeeded', 'failed'];

const TRANSITIONS: Record<string, string[]> = {
  running: ['running', 'waiting_input', 'waiting_approval', 'paused', 'succeeded', 'failed'],
  waiting_input: ['running', 'waiting_input', 'waiting_approval', 'succeeded', 'failed'],
  waiting_approval: ['running', 'waiting_input', 'waiting_approval', 'succeeded', 'failed'],
  paused: ['succeeded', 'failed'],
};

const ACTIVE_SQL = "('queued','running','waiting_input','waiting_approval','paused')";

export interface RunTableRow {
  id: string;
  workspace_id: string;
  task_id: string;
  agent_profile_id: string;
  bot_principal_id: string;
  status: string;
  attempt: number;
  max_attempts: number;
  lease_token: string | null;
  lease_expires_at: string | null;
  progress: number | null;
  step: string | null;
  last_heartbeat_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  last_message: string;
  triggered_by: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface RunEventTableRow {
  id: string;
  run_id: string;
  attempt: number;
  event_id: string;
  type: string;
  level: string;
  message: string;
  payload_json: string;
  is_stale: number;
  created_at: string;
}

export interface RunDto {
  id: string;
  workspaceId: string;
  taskId: string;
  agentProfileId: string;
  botPrincipalId: string;
  botName?: string;
  status: string;
  attempt: number;
  maxAttempts: number;
  leaseExpiresAt: string | null;
  hasLease: boolean;
  leaseValid: boolean;
  progress: number | null;
  step: string | null;
  lastHeartbeatAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  lastMessage: string;
  triggeredBy: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface RunEventDto {
  id: string;
  runId: string;
  attempt: number;
  eventId: string;
  type: string;
  level: string;
  message: string;
  payload: Record<string, unknown>;
  isStale: boolean;
  createdAt: string;
}

export function runToApi(row: RunTableRow, opts?: { nowIso?: string; botName?: string | null }): RunDto {
  const nowIso = opts?.nowIso ?? new Date().toISOString();
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    agentProfileId: row.agent_profile_id,
    botPrincipalId: row.bot_principal_id,
    ...(opts?.botName !== undefined && opts.botName !== null ? { botName: opts.botName } : {}),
    status: row.status,
    attempt: row.attempt,
    maxAttempts: row.max_attempts,
    leaseExpiresAt: row.lease_expires_at,
    hasLease: Boolean(row.lease_token),
    leaseValid: Boolean(row.lease_token && row.lease_expires_at && row.lease_expires_at > nowIso),
    progress: row.progress,
    step: row.step,
    lastHeartbeatAt: row.last_heartbeat_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    lastMessage: row.last_message,
    triggeredBy: row.triggered_by,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function runEventToApi(row: RunEventTableRow): RunEventDto {
  let payload: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(row.payload_json);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return {
    id: row.id,
    runId: row.run_id,
    attempt: row.attempt,
    eventId: row.event_id,
    type: row.type,
    level: row.level,
    message: row.message,
    payload,
    isStale: row.is_stale === 1,
    createdAt: row.created_at,
  };
}

export function getRunRow(db: Database.Database, runId: string): RunTableRow | undefined {
  return db.prepare('SELECT * FROM run WHERE id = ?').get(runId) as RunTableRow | undefined;
}

function botNameOf(db: Database.Database, principalId: string): string | undefined {
  const row = db.prepare('SELECT name FROM principal WHERE id = ?').get(principalId) as { name: string } | undefined;
  return row?.name;
}

function dtoOf(db: Database.Database, row: RunTableRow, nowIso?: string): RunDto {
  return runToApi(row, { nowIso, botName: botNameOf(db, row.bot_principal_id) });
}

function insertRunEvent(
  db: Database.Database,
  input: {
    runId: string; attempt: number; eventId?: string; type: string; level?: string; message?: string;
    payload?: Record<string, unknown>; isStale?: boolean; now: string;
  },
): boolean {
  const info = db
    .prepare(
      `INSERT OR IGNORE INTO run_event (id, run_id, attempt, event_id, type, level, message, payload_json, is_stale, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      `rev_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
      input.runId,
      input.attempt,
      input.eventId ?? randomUUID(),
      input.type,
      input.level ?? 'info',
      input.message ?? '',
      JSON.stringify(input.payload ?? {}),
      input.isStale ? 1 : 0,
      input.now,
    );
  return info.changes === 1;
}

function writeRunAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; runId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'run', input.runId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
}

function clampTtl(value: unknown, fallback = 60): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(600, Math.max(5, Math.round(value)));
}

function plusSeconds(nowIso: string, seconds: number): string {
  return new Date(Date.parse(nowIso) + seconds * 1000).toISOString();
}

function assertProgress(value: unknown): void {
  if (value === undefined || value === null) return;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
    throw new ValidationError('invalid_progress');
  }
}

function loadTaskForUser(db: Database.Database, taskId: string, actorId: string) {
  const ctx = getVisibleTaskContext(db, taskId, actorId);
  if (!ctx) throw new TaskNotFoundError(taskId);
  return ctx;
}

function loadRunForActor(db: Database.Database, runId: string, actorId: string): RunTableRow {
  const run = getRunRow(db, runId);
  if (!run) throw new RunNotFoundError(runId);
  if (!getVisibleTaskContext(db, run.task_id, actorId)) throw new RunNotFoundError(runId);
  return run;
}

function pickHumanRecipients(db: Database.Database, taskRow: TaskTableRow, triggeredBy: string | null): string[] {
  const out: string[] = [];
  for (const candidate of [triggeredBy, taskRow.owner_id]) {
    if (!candidate || out.includes(candidate)) continue;
    const p = db.prepare("SELECT id FROM principal WHERE id = ? AND kind = 'user' AND status = 'active'").get(candidate) as { id: string } | undefined;
    if (p) out.push(p.id);
  }
  return out;
}

function pickHumanRecipient(db: Database.Database, taskRow: TaskTableRow, triggeredBy: string | null): string | null {
  for (const candidate of [taskRow.owner_id, triggeredBy]) {
    if (!candidate) continue;
    const p = db.prepare("SELECT id FROM principal WHERE id = ? AND kind = 'user' AND status = 'active'").get(candidate) as { id: string } | undefined;
    if (p) return p.id;
  }
  return null;
}

function markRunLost(
  db: Database.Database,
  run: RunTableRow,
  now: string,
  reasonText: string,
  actorIdForNotify: string,
): void {
  db.prepare(
    `UPDATE run SET status = 'lost', lease_token = NULL, lease_expires_at = NULL, ended_at = ?, version = version + 1, updated_at = ? WHERE id = ?`,
  ).run(now, now, run.id);
  insertRunEvent(db, {
    runId: run.id, attempt: run.attempt, type: 'status', level: 'warning', message: reasonText, now,
    payload: { from: run.status, to: 'lost' },
  });
  const task = db.prepare('SELECT * FROM task WHERE id = ?').get(run.task_id) as TaskTableRow | undefined;
  if (task) {
    const recipientId = pickHumanRecipient(db, task, run.triggered_by);
    if (recipientId) {
      emitNotification(db, {
        workspaceId: run.workspace_id,
        recipientId,
        kind: 'failure',
        title: `执行失联（租约过期）：${task.title}`,
        body: reasonText,
        taskId: run.task_id,
        actorId: actorIdForNotify,
        dedupeKey: `run-lost:${run.id}:attempt-${run.attempt}`,
        skipSelf: false,
        nowIso: now,
      });
    }
  }
}

export function sweepExpiredRunsForTask(db: Database.Database, taskId: string, nowIso: string): number {
  const expired = db
    .prepare("SELECT * FROM run WHERE task_id = ? AND status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?")
    .all(taskId, nowIso) as RunTableRow[];
  for (const run of expired) {
    markRunLost(db, run, nowIso, '租约到期未续期，Run 标记 lost', run.bot_principal_id);
  }
  return expired.length;
}

export function createRun(
  db: Database.Database,
  input: { taskId: string; actorId: string; profileId: string; workspaceId?: string; nowIso?: string },
): RunDto {
  const now = input.nowIso ?? new Date().toISOString();
  const ctx = loadTaskForUser(db, input.taskId, input.actorId);
  if (!canEditProjectTasks(db, ctx.project, input.actorId)) throw new PermissionDeniedError('task_edit_required');
  const workspaceId = input.workspaceId ?? ctx.project.workspaceId;
  const profile = getAgentProfileRow(db, input.profileId);
  if (!profile || profile.workspace_id !== workspaceId) throw new ValidationError('invalid_agent_profile');
  if (profile.enabled !== 1) throw new GuardRejectedError('agent_profile_disabled');
  const botPrincipal = db.prepare('SELECT status FROM principal WHERE id = ?').get(profile.principal_id) as { status: string } | undefined;
  if (!botPrincipal || botPrincipal.status !== 'active') throw new ValidationError('invalid_bot_principal');
  if (!canReadProject(db, ctx.project, profile.principal_id)) {
    throw new PermissionDeniedError('bot_lacks_project_access');
  }

  const id = `run_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  db.transaction(() => {
    sweepExpiredRunsForTask(db, input.taskId, now);
    const active = db.prepare(`SELECT id FROM run WHERE task_id = ? AND status IN ${ACTIVE_SQL}`).get(input.taskId);
    if (active) throw new GuardRejectedError('active_run_already_exists');

    db.prepare(
      `INSERT INTO run (id, workspace_id, task_id, agent_profile_id, bot_principal_id, status, attempt, max_attempts, last_message, triggered_by, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'queued', 1, ?, '', ?, 1, ?, ?)`,
    ).run(id, workspaceId, input.taskId, profile.id, profile.principal_id, profile.max_attempts, input.actorId, now, now);
    insertRunEvent(db, {
      runId: id, attempt: 1, type: 'status', message: 'Run 已排队创建', payload: { status: 'queued' }, now,
    });
    writeRunAudit(db, {
      workspaceId, actorId: input.actorId, action: 'run.created', runId: id,
      payload: { runId: id, taskId: input.taskId, profileId: profile.id }, now,
    });
  })();

  return dtoOf(db, getRunRow(db, id)!, now);
}

export function claimRun(
  db: Database.Database,
  input: { runId: string; actorId: string; botPrincipalId?: string; leaseTtlSeconds?: number; nowIso?: string },
): { run: RunDto; leaseToken: string } {
  const now = input.nowIso ?? new Date().toISOString();
  const initial = loadRunForActor(db, input.runId, input.actorId);
  if (input.botPrincipalId !== undefined && input.botPrincipalId !== initial.bot_principal_id) {
    throw new PermissionDeniedError('not_run_bot_principal');
  }
  const ttl = clampTtl(input.leaseTtlSeconds, 60);
  const token = randomUUID();
  const expiresAt = plusSeconds(now, ttl);

  db.transaction(() => {
    const current = getRunRow(db, input.runId)!;
    if (current.status !== 'queued') throw new GuardRejectedError('run_already_claimed');
    db.prepare(
      `UPDATE run SET status = 'running', lease_token = ?, lease_expires_at = ?, started_at = COALESCE(started_at, ?), version = version + 1, updated_at = ?
       WHERE id = ? AND status = 'queued' AND version = ?`,
    ).run(token, expiresAt, now, now, current.id, current.version);
    insertRunEvent(db, {
      runId: current.id, attempt: current.attempt, type: 'status', message: 'Run 已被领用进入执行',
      payload: { status: 'running', attempt: current.attempt }, now,
    });
    writeRunAudit(db, {
      workspaceId: current.workspace_id, actorId: input.actorId, action: 'run.claimed', runId: current.id,
      payload: { runId: current.id, attempt: current.attempt, leaseExpiresAt: expiresAt }, now,
    });
  })();

  return { run: dtoOf(db, getRunRow(db, input.runId)!, now), leaseToken: token };
}

export function heartbeatRun(
  db: Database.Database,
  input: { runId: string; actorId: string; leaseToken: string; progress?: number; step?: string; extendLeaseSeconds?: number; nowIso?: string },
): { outcome: 'ok' | 'stale' | 'expired'; run: RunDto } {
  const now = input.nowIso ?? new Date().toISOString();
  const run = loadRunForActor(db, input.runId, input.actorId);

  if (run.status === 'lost') {
    return { outcome: 'expired', run: dtoOf(db, run, now) };
  }

  const tokenMatches = Boolean(run.lease_token && input.leaseToken && run.lease_token === input.leaseToken);
  if (run.status === 'running' && tokenMatches) {
    if (run.lease_expires_at && run.lease_expires_at <= now) {
      db.transaction(() => {
        markRunLost(db, run, now, '租约到期未续期，心跳失败标记 lost', run.bot_principal_id);
      })();
      return { outcome: 'expired', run: dtoOf(db, getRunRow(db, run.id)!, now) };
    }
    assertProgress(input.progress);
    const ttl = clampTtl(input.extendLeaseSeconds, 60);
    const expiresAt = plusSeconds(now, ttl);
    db.transaction(() => {
      db.prepare(
        `UPDATE run SET lease_expires_at = ?, last_heartbeat_at = ?, progress = COALESCE(?, progress), step = COALESCE(?, step), version = version + 1, updated_at = ? WHERE id = ?`,
      ).run(expiresAt, now, input.progress ?? null, input.step ?? null, now, run.id);
      db.prepare('UPDATE agent_profile SET last_heartbeat_at = ?, updated_at = ? WHERE id = ?').run(now, now, run.agent_profile_id);
      insertRunEvent(db, {
        runId: run.id, attempt: run.attempt, type: 'heartbeat', message: input.step || '心跳续租',
        payload: { progress: input.progress ?? run.progress }, now,
      });
    })();
    return { outcome: 'ok', run: dtoOf(db, getRunRow(db, run.id)!, now) };
  }

  db.transaction(() => {
    insertRunEvent(db, {
      runId: run.id, attempt: run.attempt, type: 'late_result', message: '失效租约的心跳（已忽略，仅存档）',
      payload: { sourceType: 'heartbeat', reportedProgress: input.progress ?? null, reportedStep: input.step ?? null }, isStale: true, now,
    });
  })();
  return { outcome: 'stale', run: dtoOf(db, run, now) };
}

export interface RunEventInput {
  eventId?: string;
  type: string;
  level?: string;
  message?: string;
  payload?: Record<string, unknown>;
}

export function appendRunEvents(
  db: Database.Database,
  input: { runId: string; actorId: string; leaseToken: string; events: RunEventInput[]; nowIso?: string },
): { stale: boolean; inserted: number; duplicates: number; run: RunDto } {
  const now = input.nowIso ?? new Date().toISOString();
  const run = loadRunForActor(db, input.runId, input.actorId);
  if (!Array.isArray(input.events) || input.events.length === 0) throw new ValidationError('invalid_events');
  for (const ev of input.events) {
    if (!ev || typeof ev.type !== 'string' || !ev.type.trim() || ev.type.length > 32) throw new ValidationError('invalid_event_type');
    if (ev.eventId !== undefined && (typeof ev.eventId !== 'string' || !ev.eventId.trim())) throw new ValidationError('invalid_event_id');
    if (ev.payload !== undefined && (!ev.payload || typeof ev.payload !== 'object' || Array.isArray(ev.payload))) {
      throw new ValidationError('invalid_event_payload');
    }
  }

  const leaseValid = Boolean(
    run.lease_token && run.lease_token === input.leaseToken && ACTIVE_RUN_STATUSES.includes(run.status) &&
    run.lease_expires_at && run.lease_expires_at > now,
  );

  let inserted = 0;
  let duplicates = 0;
  db.transaction(() => {
    for (const ev of input.events) {
      const ok = insertRunEvent(db, {
        runId: run.id,
        attempt: run.attempt,
        eventId: ev.eventId,
        type: ev.type.trim(),
        level: ev.level ?? 'info',
        message: ev.message ?? '',
        payload: ev.payload ?? {},
        isStale: !leaseValid,
        now,
      });
      if (ok) inserted += 1;
      else duplicates += 1;
    }
    if (leaseValid) {
      let nextProgress: number | undefined;
      for (const ev of input.events) {
        if (ev.type === 'progress' && ev.payload && typeof ev.payload.progress === 'number') {
          const p = ev.payload.progress;
          if (Number.isFinite(p) && p >= 0 && p <= 100) nextProgress = p;
        }
      }
      db.prepare(
        `UPDATE run SET last_heartbeat_at = ?, updated_at = ?, progress = COALESCE(?, progress) WHERE id = ?`,
      ).run(now, now, nextProgress ?? null, run.id);
      db.prepare('UPDATE agent_profile SET last_heartbeat_at = ?, updated_at = ? WHERE id = ?').run(now, now, run.agent_profile_id);
    }
  })();

  return { stale: !leaseValid, inserted, duplicates, run: dtoOf(db, getRunRow(db, run.id)!, now) };
}

export function reportRunStatus(
  db: Database.Database,
  input: {
    runId: string; actorId: string; leaseToken: string; status: string; message?: string; progress?: number; nowIso?: string;
    artifact?: { title?: string; summary?: string; links?: unknown };
    submitForReview?: boolean; reviewerId?: string; criteria?: string;
    schemeForType?: (typeId: string) => StatusSchemeDefinition;
  },
): { outcome: 'ok' | 'stale' | 'expired'; stale: boolean; run: RunDto; artifact?: ArtifactRecord; review?: ReviewRecord | null; taskRow?: TaskTableRow } {
  const now = input.nowIso ?? new Date().toISOString();
  const run = loadRunForActor(db, input.runId, input.actorId);
  if (typeof input.status !== 'string' || !REPORTABLE_STATUSES.includes(input.status)) {
    throw new ValidationError('invalid_report_status');
  }
  assertProgress(input.progress);

  const tokenMatches = Boolean(run.lease_token && input.leaseToken && run.lease_token === input.leaseToken);
  if (run.status === 'running' && tokenMatches && run.lease_expires_at && run.lease_expires_at <= now) {
    db.transaction(() => {
      markRunLost(db, run, now, '租约到期未续期，上报时标记 lost', run.bot_principal_id);
    })();
    return { outcome: 'expired', stale: false, run: dtoOf(db, getRunRow(db, run.id)!, now) };
  }

  const leaseValid = Boolean(
    tokenMatches && ACTIVE_RUN_STATUSES.includes(run.status) && run.lease_expires_at && run.lease_expires_at > now,
  );

  if (!leaseValid) {
    db.transaction(() => {
      insertRunEvent(db, {
        runId: run.id,
        attempt: run.attempt,
        type: 'late_result',
        level: 'warning',
        message: input.message || `晚到结果汇报：${input.status}（未生效，仅存档）`,
        payload: { reportedStatus: input.status, progress: input.progress ?? null },
        isStale: true,
        now,
      });
    })();
    return { outcome: 'stale', stale: true, run: dtoOf(db, run, now) };
  }

  const allowed = TRANSITIONS[run.status] ?? [];
  if (!allowed.includes(input.status)) {
    throw new GuardRejectedError(`invalid_run_transition:${run.status}->${input.status}`);
  }

  const terminal = input.status === 'succeeded' || input.status === 'failed';
  const expiresAt = terminal ? null : plusSeconds(now, 60);
  const message = input.message ?? run.last_message;

  let createdArtifact: ArtifactRecord | undefined;
  let createdReview: ReviewRecord | null = null;
  const statusBeforeUpdate = run.status;

  db.transaction(() => {
    db.prepare(
      `UPDATE run SET status = ?, progress = COALESCE(?, progress), last_message = ?, last_heartbeat_at = ?,
       lease_expires_at = ?, lease_token = CASE WHEN ? THEN NULL ELSE lease_token END,
       ended_at = CASE WHEN ? THEN ? ELSE ended_at END, version = version + 1, updated_at = ?
       WHERE id = ?`,
    ).run(input.status, input.progress ?? null, message, now, expiresAt, terminal ? 1 : 0, terminal ? 1 : 0, now, now, run.id);
    db.prepare('UPDATE agent_profile SET last_heartbeat_at = ?, updated_at = ? WHERE id = ?').run(now, now, run.agent_profile_id);
    insertRunEvent(db, {
      runId: run.id, attempt: run.attempt, type: input.status === 'failed' ? 'error' : 'status',
      level: input.status === 'failed' ? 'error' : 'info',
      message: message || `状态汇报：${input.status}`,
      payload: { status: input.status, progress: input.progress ?? run.progress }, now,
    });
    writeRunAudit(db, {
      workspaceId: run.workspace_id, actorId: input.actorId, action: 'run.reported', runId: run.id,
      payload: { runId: run.id, status: input.status, attempt: run.attempt }, now,
    });

    if (input.artifact !== undefined && (!input.artifact || typeof input.artifact !== 'object' || Array.isArray(input.artifact))) {
      throw new ValidationError('invalid_artifact');
    }

    const deliverableRequested = input.status === 'succeeded' && (input.artifact !== undefined || input.submitForReview === true);
    if (deliverableRequested) {
      if (!input.schemeForType) throw new ValidationError('scheme_required');
      const submitReviewFlag = input.artifact !== undefined ? input.submitForReview !== false : true;
      const result = createArtifactVersion(db, {
        workspaceId: run.workspace_id,
        taskId: run.task_id,
        actorId: input.actorId,
        submittedByOverride: run.bot_principal_id,
        runId: run.id,
        title: input.artifact?.title,
        summary: input.artifact?.summary !== undefined ? input.artifact.summary : message,
        links: input.artifact?.links,
        submitForReview: submitReviewFlag,
        reviewerId: input.reviewerId,
        criteria: input.criteria,
        schemeForType: input.schemeForType,
        nowIso: now,
      });
      createdArtifact = result.artifact;
      createdReview = result.review;
      insertRunEvent(db, {
        runId: run.id, attempt: run.attempt, type: 'artifact',
        message: result.review
          ? `Bot 已提交交付 v${result.artifact.artifactVersion} 并送审`
          : `Bot 已提交交付 v${result.artifact.artifactVersion}（未送审）`,
        payload: { artifactId: result.artifact.id, reviewId: result.review?.id ?? null, artifactVersion: result.artifact.artifactVersion, submitForReview: submitReviewFlag },
        now,
      });
    }

    const task = db.prepare('SELECT * FROM task WHERE id = ?').get(run.task_id) as TaskTableRow | undefined;
    if (task && statusBeforeUpdate !== input.status) {
      const botLabel = botNameOf(db, run.bot_principal_id) ?? 'Bot';
      const summaryPrefix: Record<string, string> = {
        running: '[Bot 正在执行]',
        waiting_input: '[Bot 等待反馈]',
        waiting_approval: '[Bot 等待审批]',
        succeeded: '[Bot 结果已提交]',
        failed: '[Bot 执行失败]',
      };
      const suffix: Record<string, string> = {
        running: '',
        waiting_input: '（在评论区回复即可唤醒继续执行）',
        waiting_approval: '',
        succeeded: '（待审核验收，任务业务状态以审核结果为准）',
        failed: '（可查看运行详情或重试）',
      };
      const prefix = summaryPrefix[input.status];
      if (prefix) {
        const bodyText = `${prefix} ${botLabel}：${message || (input.status === 'waiting_input' ? '需要补充信息后继续' : '状态更新')}${suffix[input.status]}`;
        db.prepare(
          `INSERT INTO comment (id, workspace_id, task_id, parent_comment_id, body, kind, created_by, created_at, updated_at, version)
           VALUES (?, ?, ?, NULL, ?, 'bot', ?, ?, ?, 1)`,
        ).run(`cm_${randomUUID().replace(/-/g, '').slice(0, 16)}`, run.workspace_id, run.task_id, bodyText, run.bot_principal_id, now, now);
      }
    }
    if (task) {
      const recipientId = pickHumanRecipient(db, task, run.triggered_by);
      if (input.status === 'waiting_input' || input.status === 'waiting_approval') {
        const isInput = input.status === 'waiting_input';
        for (const target of pickHumanRecipients(db, task, run.triggered_by)) {
          emitNotification(db, {
            workspaceId: run.workspace_id, recipientId: target, kind: isInput ? 'feedback' : 'review',
            title: isInput ? `Bot 等待反馈：${task.title}` : `Bot 执行等待审批：${task.title}`,
            body: message || (isInput ? '需要补充信息后继续执行' : '执行需要审批后继续'),
            taskId: run.task_id, actorId: run.bot_principal_id,
            dedupeKey: `${isInput ? 'run-waiting-input' : 'run-waiting-approval'}:${run.id}:attempt-${run.attempt}`,
            skipSelf: false, nowIso: now,
          });
        }
      } else if (recipientId && input.status === 'failed') {
        emitNotification(db, {
          workspaceId: run.workspace_id, recipientId, kind: 'failure',
          title: `Bot 执行失败：${task.title}`, body: message || `第 ${run.attempt} 次执行失败`,
          taskId: run.task_id, actorId: run.bot_principal_id, dedupeKey: `run-failed:${run.id}`, skipSelf: false, nowIso: now,
        });
      } else if (recipientId && input.status === 'succeeded') {
        emitNotification(db, {
          workspaceId: run.workspace_id, recipientId, kind: 'feedback',
          title: `Bot 执行已提交结果：${task.title}`, body: message || '执行完成，请审核交付；任务业务状态未自动变更',
          taskId: run.task_id, actorId: run.bot_principal_id, dedupeKey: `run-succeeded:${run.id}`, skipSelf: false, nowIso: now,
        });
      }
    }
  })();

  const freshRunDto = dtoOf(db, getRunRow(db, run.id)!, now);
  if (createdArtifact) {
    const taskRow = db.prepare('SELECT * FROM task WHERE id = ?').get(run.task_id) as TaskTableRow;
    return { outcome: 'ok', stale: false, run: freshRunDto, artifact: createdArtifact, review: createdReview, taskRow };
  }
  return { outcome: 'ok', stale: false, run: freshRunDto };
}

export function controlRun(
  db: Database.Database,
  input: { runId: string; actorId: string; action: string; expectedVersion: number; reason?: string; nowIso?: string },
): {
  action: string; applied: boolean; requested?: boolean; message?: string; revokedLease?: boolean; run: RunDto;
} {
  const now = input.nowIso ?? new Date().toISOString();
  const run = loadRunForActor(db, input.runId, input.actorId);
  const ctx = getVisibleTaskContext(db, run.task_id, input.actorId)!;
  if (!canEditProjectTasks(db, ctx.project, input.actorId)) throw new PermissionDeniedError('task_edit_required');
  if (!['pause', 'resume', 'cancel', 'retry', 'takeover'].includes(input.action)) {
    throw new ValidationError('invalid_control_action');
  }
  if (run.version !== input.expectedVersion) throw new VersionConflictError(run.id);

  const result = db.transaction(() => {
    const current = getRunRow(db, run.id)!;
    if (current.version !== input.expectedVersion) throw new VersionConflictError(current.id);

    let computed: { action: string; applied: boolean; requested?: boolean; message?: string; revokedLease?: boolean };

    if (input.action === 'pause') {
      if (current.status !== 'running') throw new GuardRejectedError('invalid_control_state');
      const profile = getAgentProfileRow(db, current.agent_profile_id);
      let pauseCapable = true;
      if (profile) {
        try {
          const caps = JSON.parse(profile.control_caps_json) as { pause?: unknown };
          pauseCapable = caps.pause !== false;
        } catch {
          pauseCapable = true;
        }
      }
      if (!pauseCapable) {
        db.prepare('UPDATE run SET version = version + 1, updated_at = ? WHERE id = ?').run(now, current.id);
        insertRunEvent(db, {
          runId: current.id, attempt: current.attempt, type: 'control',
          message: 'adapter 不支持强制暂停，已发送暂停请求待外部确认',
          payload: { action: 'pause', adapterApplied: false, requested: true }, now,
        });
        computed = {
          action: 'pause', applied: false, requested: true,
          message: 'adapter 不支持强制暂停，已发送暂停请求并明确状态',
        };
      } else {
        db.prepare("UPDATE run SET status = 'paused', version = version + 1, updated_at = ? WHERE id = ?").run(now, current.id);
        insertRunEvent(db, {
          runId: current.id, attempt: current.attempt, type: 'control', message: '用户请求暂停，Run 已暂停',
          payload: { action: 'pause', adapterApplied: true }, now,
        });
        computed = { action: 'pause', applied: true };
      }
    } else if (input.action === 'resume') {
      if (!['paused', 'waiting_input', 'waiting_approval'].includes(current.status)) {
        throw new GuardRejectedError('invalid_control_state');
      }
      const resumeExpiresAt = plusSeconds(now, 60);
      db.prepare("UPDATE run SET status = 'running', lease_expires_at = CASE WHEN lease_token IS NOT NULL THEN ? ELSE lease_expires_at END, last_heartbeat_at = ?, version = version + 1, updated_at = ? WHERE id = ?")
        .run(resumeExpiresAt, now, now, current.id);
      insertRunEvent(db, {
        runId: current.id, attempt: current.attempt, type: 'control', message: '用户恢复执行',
        payload: { action: 'resume', adapterApplied: true }, now,
      });
      computed = { action: 'resume', applied: true };
    } else if (input.action === 'cancel' || input.action === 'takeover') {
      if (!ACTIVE_RUN_STATUSES.includes(current.status)) throw new GuardRejectedError('invalid_control_state');
      db.prepare(
        "UPDATE run SET status = 'canceled', lease_token = NULL, lease_expires_at = NULL, ended_at = ?, version = version + 1, updated_at = ? WHERE id = ?",
      ).run(now, now, current.id);
      const isTakeover = input.action === 'takeover';
      insertRunEvent(db, {
        runId: current.id, attempt: current.attempt, type: 'control',
        message: isTakeover ? '人工接管，旧执行租约已撤销' : '用户取消执行，租约已撤销',
        payload: { action: input.action, reason: input.reason ?? null }, now,
      });
      computed = isTakeover ? { action: 'takeover', applied: true, revokedLease: true } : { action: 'cancel', applied: true };
    } else if (input.action === 'retry') {
      const retryableBase = current.status === 'failed' || current.status === 'lost' || current.status === 'canceled';
      let retryableReviewed = false;
      if (current.status === 'succeeded') {
        const latestReview = db.prepare('SELECT status FROM review WHERE run_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(current.id) as { status: string } | undefined;
        retryableReviewed = latestReview?.status === 'changes_requested';
      }
      if (!retryableBase && !retryableReviewed) {
        throw new GuardRejectedError('invalid_control_state');
      }
      if (current.attempt >= current.max_attempts) throw new GuardRejectedError('max_attempts_exceeded');
      const otherActive = db.prepare(`SELECT id FROM run WHERE task_id = ? AND id != ? AND status IN ${ACTIVE_SQL}`).get(current.task_id, current.id);
      if (otherActive) throw new GuardRejectedError('active_run_already_exists');
      const nextAttempt = current.attempt + 1;
      db.prepare(
        `UPDATE run SET status = 'queued', attempt = ?, lease_token = NULL, lease_expires_at = NULL, ended_at = NULL, progress = NULL, started_at = NULL, version = version + 1, updated_at = ? WHERE id = ?`,
      ).run(nextAttempt, now, current.id);
      insertRunEvent(db, {
        runId: current.id, attempt: nextAttempt, type: 'control', message: `重试已重新排队 attempt ${nextAttempt}`,
        payload: { action: 'retry', attempt: nextAttempt }, now,
      });
      computed = { action: 'retry', applied: true };
    } else {
      throw new ValidationError('invalid_control_action');
    }

    writeRunAudit(db, {
      workspaceId: current.workspace_id, actorId: input.actorId, action: `run.control.${input.action}`, runId: current.id,
      payload: { action: input.action, applied: computed.applied }, now,
    });
    return { ...computed, run: dtoOf(db, getRunRow(db, current.id)!, now) };
  })();

  return result;
}

export function listTaskRuns(
  db: Database.Database,
  input: { taskId: string; actorId: string; nowIso?: string },
): { runs: RunDto[]; activeRun: RunDto | null } {
  const now = input.nowIso ?? new Date().toISOString();
  loadTaskForUser(db, input.taskId, input.actorId);
  db.transaction(() => {
    sweepExpiredRunsForTask(db, input.taskId, now);
  })();
  const rows = db
    .prepare('SELECT * FROM run WHERE task_id = ? ORDER BY created_at DESC, rowid DESC')
    .all(input.taskId) as RunTableRow[];
  const runs = rows.map((r) => dtoOf(db, r, now));
  const activeRun = runs.find((r) => ACTIVE_RUN_STATUSES.includes(r.status)) ?? null;
  return { runs, activeRun };
}

export function getRunDetail(
  db: Database.Database,
  input: { runId: string; actorId: string; attempt?: number; nowIso?: string },
): { run: RunDto; events: RunEventDto[] } {
  const now = input.nowIso ?? new Date().toISOString();
  const run = loadRunForActor(db, input.runId, input.actorId);
  const rows = input.attempt !== undefined
    ? (db.prepare('SELECT * FROM run_event WHERE run_id = ? AND attempt = ? ORDER BY created_at ASC, rowid ASC').all(run.id, input.attempt) as RunEventTableRow[])
    : (db.prepare('SELECT * FROM run_event WHERE run_id = ? ORDER BY created_at ASC, rowid ASC').all(run.id) as RunEventTableRow[]);
  return { run: dtoOf(db, run, now), events: rows.map(runEventToApi) };
}

export function resumeWaitingInputRunForFeedback(
  db: Database.Database,
  input: { taskId: string; actorId: string; commentId: string; nowIso?: string },
): { woken: boolean; runId?: string } {
  const now = input.nowIso ?? new Date().toISOString();
  const principal = db.prepare('SELECT kind, status FROM principal WHERE id = ?').get(input.actorId) as { kind: string; status: string } | undefined;
  if (!principal || principal.kind !== 'user' || principal.status !== 'active') return { woken: false };
  if (!getVisibleTaskContext(db, input.taskId, input.actorId)) return { woken: false };

  const candidate = db.prepare(
    "SELECT * FROM run WHERE task_id = ? AND status = 'waiting_input' ORDER BY created_at DESC, rowid DESC LIMIT 1",
  ).get(input.taskId) as RunTableRow | undefined;
  if (!candidate) return { woken: false };

  db.transaction(() => {
    db.prepare(
      "UPDATE run SET status = 'running', lease_expires_at = ?, last_heartbeat_at = ?, version = version + 1, updated_at = ? WHERE id = ? AND status = 'waiting_input'",
    ).run(plusSeconds(now, 60), now, now, candidate.id);
    insertRunEvent(db, {
      runId: candidate.id,
      attempt: candidate.attempt,
      type: 'status',
      message: '收到人类反馈回复，Run 从等待输入恢复执行',
      payload: { from: 'waiting_input', to: 'running', commentId: input.commentId },
      now,
    });
  })();

  return { woken: true, runId: candidate.id };
}

export type AgentWorkloadView = 'active' | 'running' | 'waiting' | 'exception' | 'all';

export interface WorkloadSummary {
  runningCount: number;
  queuedCount: number;
  waitingCount: number;
  lostCount: number;
  failedCount: number;
  activeCount: number;
  onlineBots: number;
  enabledBots: number;
  totalBots: number;
}

export interface BotLoadSummary {
  profileId: string;
  principalId: string;
  displayName: string;
  adapter: string;
  online: boolean;
  enabled: boolean;
  queuedCount: number;
  runningCount: number;
  waitingCount: number;
  activeCount: number;
}

export type WorkloadRunItem = RunDto & {
  taskTitle: string;
  projectId: string;
  taskStatusCategory: string;
};

export function getAgentWorkload(
  db: Database.Database,
  input: { workspaceId?: string; actorId: string; view?: AgentWorkloadView; nowIso?: string },
): { runs: WorkloadRunItem[]; summary: WorkloadSummary; botLoad: BotLoadSummary[] } {
  const now = input.nowIso ?? new Date().toISOString();
  const workspaceId = input.workspaceId ?? 'ws-default';
  const view: AgentWorkloadView = input.view ?? 'active';

  // 读取前清理过期租约，保证运行中/失联统计实时准确
  const expiredTasks = db
    .prepare("SELECT DISTINCT task_id FROM run WHERE workspace_id = ? AND status = 'running' AND lease_expires_at IS NOT NULL AND lease_expires_at <= ?")
    .all(workspaceId, now) as Array<{ task_id: string }>;
  if (expiredTasks.length > 0) {
    db.transaction(() => {
      for (const row of expiredTasks) sweepExpiredRunsForTask(db, row.task_id, now);
    })();
  }

  const visibleProjectIds = new Set(listVisibleProjects(db, workspaceId, input.actorId).map((p) => p.id));
  const rows = db
    .prepare(
      `SELECT r.*, t.title AS task_title, t.project_id AS task_project_id, t.status_category AS task_status_category
       FROM run r JOIN task t ON t.id = r.task_id
       WHERE r.workspace_id = ? AND t.archived_at IS NULL
       ORDER BY r.updated_at DESC, r.rowid DESC LIMIT 300`,
    )
    .all(workspaceId) as Array<RunTableRow & { task_title: string; task_project_id: string; task_status_category: string }>;

  const visibleRuns: WorkloadRunItem[] = [];
  for (const row of rows) {
    if (!visibleProjectIds.has(row.task_project_id)) continue;
    const base = dtoOf(db, row, now);
    visibleRuns.push({
      ...base,
      taskTitle: row.task_title,
      projectId: row.task_project_id,
      taskStatusCategory: row.task_status_category,
    });
  }

  const isWaiting = (s: string) => s === 'waiting_input' || s === 'waiting_approval' || s === 'paused';
  const summary: WorkloadSummary = {
    runningCount: visibleRuns.filter((r) => r.status === 'running').length,
    queuedCount: visibleRuns.filter((r) => r.status === 'queued').length,
    waitingCount: visibleRuns.filter((r) => isWaiting(r.status)).length,
    lostCount: visibleRuns.filter((r) => r.status === 'lost').length,
    failedCount: visibleRuns.filter((r) => r.status === 'failed').length,
    activeCount: visibleRuns.filter((r) => ACTIVE_RUN_STATUSES.includes(r.status)).length,
    onlineBots: 0,
    enabledBots: 0,
    totalBots: 0,
  };

  const profiles = listAgentProfiles(db, { workspaceId, nowIso: now });
  summary.totalBots = profiles.length;
  summary.onlineBots = profiles.filter((p) => p.online).length;
  summary.enabledBots = profiles.filter((p) => p.enabled).length;

  const botLoad: BotLoadSummary[] = profiles.map((p) => {
    const mine = visibleRuns.filter((r) => r.agentProfileId === p.id);
    return {
      profileId: p.id,
      principalId: p.principalId,
      displayName: p.displayName,
      adapter: p.adapter,
      online: p.online,
      enabled: p.enabled,
      queuedCount: mine.filter((r) => r.status === 'queued').length,
      runningCount: mine.filter((r) => r.status === 'running').length,
      waitingCount: mine.filter((r) => isWaiting(r.status)).length,
      activeCount: mine.filter((r) => ACTIVE_RUN_STATUSES.includes(r.status)).length,
    };
  });

  const filtered = view === 'all'
    ? visibleRuns
    : view === 'running'
      ? visibleRuns.filter((r) => r.status === 'running')
      : view === 'waiting'
        ? visibleRuns.filter((r) => isWaiting(r.status))
        : view === 'exception'
          ? visibleRuns.filter((r) => r.status === 'lost' || r.status === 'failed')
          : visibleRuns.filter((r) => ACTIVE_RUN_STATUSES.includes(r.status));

  return { runs: filtered, summary, botLoad };
}

export interface TaskClaimResult {
  taskId: string;
  runId: string;
  attempt: number;
  leaseExpiresAt: string;
  leaseToken: string;
  run: RunDto;
  task: BotTaskFields & {
    allowedActions: string[];
  };
}

export function deriveAllowedActions(scopes?: string[]): string[] {
  if (!scopes) return ['run.report', 'artifact.submit', 'feedback.request', 'run.events', 'run.heartbeat'];
  const out: string[] = [];
  if (scopes.includes('run.report')) out.push('run.report', 'artifact.submit', 'feedback.request');
  if (scopes.includes('run.events')) out.push('run.events');
  if (scopes.includes('run.heartbeat')) out.push('run.heartbeat');
  return out;
}

function parseAcceptanceCriteria(data: Record<string, unknown>): string[] {
  const raw = data.acceptanceCriteria ?? data.acceptance_criteria;
  if (Array.isArray(raw)) {
    return raw.filter((s): s is string => typeof s === 'string' && Boolean(s.trim())).map((s) => s.trim());
  }
  if (typeof raw === 'string') {
    return raw.split('\n').map((s) => s.trim()).filter(Boolean);
  }
  return [];
}

export function claimNextRun(
  db: Database.Database,
  input: {
    workspaceId: string;
    actorId: string;
    botPrincipalId?: string;
    profileId?: string;
    projectId?: string;
    leaseTtlSeconds?: number;
    scopes?: string[];
    nowIso?: string;
  },
): { claimed: false } | { claimed: true; taskClaimResult: TaskClaimResult } {
  const now = input.nowIso ?? new Date().toISOString();
  const isBotTokenMode = input.botPrincipalId !== undefined;
  let botPrincipalId: string;
  if (isBotTokenMode) {
    botPrincipalId = input.botPrincipalId!;
  } else {
    if (!input.profileId || typeof input.profileId !== 'string') throw new ValidationError('invalid_agent_profile');
    const profile = getAgentProfileRow(db, input.profileId);
    if (!profile || profile.workspace_id !== input.workspaceId) throw new ValidationError('invalid_agent_profile');
    botPrincipalId = profile.principal_id;
  }

  const ttl = clampTtl(input.leaseTtlSeconds, 60);

  return db.transaction((): { claimed: false } | { claimed: true; taskClaimResult: TaskClaimResult } => {
    const candidates = (input.projectId
      ? db.prepare(
          `SELECT r.*, t.title AS task_title, t.code AS task_code, t.description AS task_description, t.priority AS task_priority, t.project_id, t.data_json
           FROM run r JOIN task t ON t.id = r.task_id
           WHERE r.workspace_id = ? AND r.bot_principal_id = ? AND r.status = 'queued' AND t.archived_at IS NULL AND t.project_id = ?
           ORDER BY r.created_at ASC, r.rowid ASC LIMIT 50`,
        ).all(input.workspaceId, botPrincipalId, input.projectId)
      : db.prepare(
          `SELECT r.*, t.title AS task_title, t.code AS task_code, t.description AS task_description, t.priority AS task_priority, t.project_id, t.data_json
           FROM run r JOIN task t ON t.id = r.task_id
           WHERE r.workspace_id = ? AND r.bot_principal_id = ? AND r.status = 'queued' AND t.archived_at IS NULL
           ORDER BY r.created_at ASC, r.rowid ASC LIMIT 50`,
        ).all(input.workspaceId, botPrincipalId)) as Array<RunTableRow & {
          task_title: string; task_code: string | null; task_description: string; task_priority: string; project_id: string; data_json: string;
        }>;

    for (const cand of candidates) {
      const profile = getAgentProfileRow(db, cand.agent_profile_id);
      if (!profile || profile.enabled !== 1) continue;
      const ctx = getVisibleTaskContext(db, cand.task_id, botPrincipalId);
      if (!ctx || ctx.project.workspaceId !== input.workspaceId || ctx.project.status !== 'active') continue;
      if (!isBotTokenMode && !canEditProjectTasks(db, ctx.project, input.actorId)) continue;

      const leaseToken = randomUUID();
      const leaseExpiresAt = plusSeconds(now, ttl);
      const updated = db.prepare(
        `UPDATE run SET status = 'running', lease_token = ?, lease_expires_at = ?, started_at = COALESCE(started_at, ?), version = version + 1, updated_at = ?
         WHERE id = ? AND status = 'queued' AND version = ?`,
      ).run(leaseToken, leaseExpiresAt, now, now, cand.id, cand.version);
      if (updated.changes !== 1) continue;

      insertRunEvent(db, {
        runId: cand.id, attempt: cand.attempt, type: 'status', message: 'Run 已被 claim-next 原子领用',
        payload: { status: 'running', via: 'claim-next' }, now,
      });
      writeRunAudit(db, {
        workspaceId: input.workspaceId, actorId: input.actorId, action: 'run.claimed', runId: cand.id,
        payload: { runId: cand.id, via: 'claim-next', attempt: cand.attempt, leaseExpiresAt }, now,
      });

      const taskFields = buildBotTaskFields(db, ctx.row);
      const freshRun = getRunRow(db, cand.id)!;
      return {
        claimed: true,
        taskClaimResult: {
          taskId: cand.task_id,
          runId: cand.id,
          attempt: cand.attempt,
          leaseExpiresAt,
          leaseToken,
          run: dtoOf(db, freshRun, now),
          task: {
            ...taskFields,
            allowedActions: deriveAllowedActions(input.scopes),
          },
        },
      };
    }

    return { claimed: false };
  })();
}
