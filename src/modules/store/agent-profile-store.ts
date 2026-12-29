import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import { AgentProfileNotFoundError, PermissionDeniedError, ValidationError, VersionConflictError } from './errors';
import {
  canManageProject,
  getProjectById,
  getWorkspaceRole,
  setProjectMember,
} from './organization-store';

export interface ControlCaps {
  pause: boolean;
  resume: boolean;
  cancel: boolean;
}

export interface AgentProfileTableRow {
  id: string;
  workspace_id: string;
  principal_id: string;
  display_name: string;
  adapter: string;
  skills_json: string;
  control_caps_json: string;
  claim_mode: string;
  max_attempts: number;
  enabled: number;
  config_ref: string | null;
  last_heartbeat_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AgentProfileDto {
  id: string;
  workspaceId: string;
  principalId: string;
  displayName: string;
  name: string;
  adapter: string;
  skills: string[];
  controlCaps: ControlCaps;
  claimMode: string;
  maxAttempts: number;
  enabled: boolean;
  configRef: string | null;
  lastHeartbeatAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  online: boolean;
  activeRunCount: number;
}

const ONLINE_WINDOW_MS = 90_000;

function parseSkills(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === 'string') : [];
  } catch {
    return [];
  }
}

function parseControlCaps(raw: string): ControlCaps {
  const base: ControlCaps = { pause: true, resume: true, cancel: true };
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.pause === 'boolean') base.pause = obj.pause;
      if (typeof obj.resume === 'boolean') base.resume = obj.resume;
      if (typeof obj.cancel === 'boolean') base.cancel = obj.cancel;
    }
  } catch {
    // keep defaults
  }
  return base;
}

export function agentProfileToApi(
  row: AgentProfileTableRow,
  opts?: { nowIso?: string; activeRunCount?: number },
): AgentProfileDto {
  const nowMs = Date.parse(opts?.nowIso ?? new Date().toISOString());
  const hbMs = row.last_heartbeat_at ? Date.parse(row.last_heartbeat_at) : NaN;
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    principalId: row.principal_id,
    displayName: row.display_name,
    name: row.display_name,
    adapter: row.adapter,
    skills: parseSkills(row.skills_json),
    controlCaps: parseControlCaps(row.control_caps_json),
    claimMode: row.claim_mode,
    maxAttempts: row.max_attempts,
    enabled: row.enabled === 1,
    configRef: row.config_ref,
    lastHeartbeatAt: row.last_heartbeat_at,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    online: Number.isFinite(hbMs) && nowMs - hbMs < ONLINE_WINDOW_MS,
    activeRunCount: opts?.activeRunCount ?? 0,
  };
}

export function getAgentProfileRow(db: Database.Database, profileId: string): AgentProfileTableRow | undefined {
  return db.prepare('SELECT * FROM agent_profile WHERE id = ?').get(profileId) as AgentProfileTableRow | undefined;
}

export function getAgentProfileById(
  db: Database.Database,
  profileId: string,
  nowIso?: string,
): AgentProfileDto | null {
  const row = getAgentProfileRow(db, profileId);
  if (!row) return null;
  return agentProfileToApi(row, { nowIso, activeRunCount: countActiveRunsForProfile(db, row.id) });
}

export function countActiveRunsForProfile(db: Database.Database, profileId: string): number {
  const row = db
    .prepare(
      "SELECT COUNT(*) AS c FROM run WHERE agent_profile_id = ? AND status IN ('queued','running','waiting_input','waiting_approval','paused')",
    )
    .get(profileId) as { c: number };
  return row.c;
}

export function listAgentProfiles(
  db: Database.Database,
  input: { workspaceId: string; nowIso?: string },
): AgentProfileDto[] {
  const rows = db
    .prepare('SELECT * FROM agent_profile WHERE workspace_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(input.workspaceId) as AgentProfileTableRow[];
  const nowIso = input.nowIso ?? new Date().toISOString();
  return rows.map((row) =>
    agentProfileToApi(row, { nowIso, activeRunCount: countActiveRunsForProfile(db, row.id) }),
  );
}

function assertWorkspaceAdmin(db: Database.Database, workspaceId: string, actorId: string): void {
  const role = getWorkspaceRole(db, actorId, workspaceId);
  if (role !== 'owner' && role !== 'admin') throw new PermissionDeniedError('workspace_admin_required');
}

function normalizeSkills(value: unknown): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || !value.every((s) => typeof s === 'string')) {
    throw new ValidationError('invalid_skills');
  }
  return value as string[];
}

function normalizeControlCaps(value: unknown, base?: ControlCaps): ControlCaps {
  const next: ControlCaps = base ?? { pause: true, resume: true, cancel: true };
  if (value === undefined) return next;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('invalid_control_caps');
  const obj = value as Record<string, unknown>;
  for (const key of ['pause', 'resume', 'cancel'] as const) {
    if (key in obj) {
      if (typeof obj[key] !== 'boolean') throw new ValidationError('invalid_control_caps');
      next[key] = obj[key] as boolean;
    }
  }
  return next;
}

function normalizeClaimMode(value: unknown): string {
  if (value === undefined) return 'manual';
  if (value !== 'manual' && value !== 'auto_assign') throw new ValidationError('invalid_claim_mode');
  return value;
}

function normalizeMaxAttempts(value: unknown): number {
  if (value === undefined) return 3;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 10) {
    throw new ValidationError('invalid_max_attempts');
  }
  return value;
}

function normalizeAdapter(value: unknown): string {
  if (value === undefined) return 'external-pull';
  if (typeof value !== 'string' || !value.trim()) throw new ValidationError('invalid_adapter');
  return value.trim();
}

function validateProjectIds(db: Database.Database, workspaceId: string, actorId: string, projectIds: unknown): string[] {
  if (projectIds === undefined) return [];
  if (!Array.isArray(projectIds) || !projectIds.every((id) => typeof id === 'string')) {
    throw new ValidationError('invalid_project_ids');
  }
  const ids = [...new Set(projectIds as string[])];
  for (const projectId of ids) {
    const project = getProjectById(db, projectId);
    if (!project || project.workspaceId !== workspaceId || !canManageProject(db, project, actorId)) {
      throw new PermissionDeniedError('project_manage_required');
    }
  }
  return ids;
}

function writeProfileAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; profileId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'agent_profile', input.profileId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
}

export function createAgentProfile(
  db: Database.Database,
  input: {
    workspaceId: string;
    actorId: string;
    principalId?: string;
    name?: string;
    displayName?: string;
    adapter?: string;
    skills?: unknown;
    controlCaps?: unknown;
    claimMode?: string;
    maxAttempts?: number;
    enabled?: boolean;
    configRef?: string | null;
    projectIds?: string[];
    nowIso?: string;
  },
): AgentProfileDto {
  assertWorkspaceAdmin(db, input.workspaceId, input.actorId);
  const now = input.nowIso ?? new Date().toISOString();
  const adapter = normalizeAdapter(input.adapter);
  const skills = normalizeSkills(input.skills);
  const controlCaps = normalizeControlCaps(input.controlCaps);
  const claimMode = normalizeClaimMode(input.claimMode);
  const maxAttempts = normalizeMaxAttempts(input.maxAttempts);
  const enabled = input.enabled === undefined ? 1 : input.enabled ? 1 : 0;
  const projectIds = validateProjectIds(db, input.workspaceId, input.actorId, input.projectIds);
  const displayNameInput = (input.displayName ?? input.name ?? '').trim();

  const id = `agp_${randomUUID().replace(/-/g, '').slice(0, 16)}`;

  db.transaction(() => {
    let principalId = input.principalId;
    let displayName = displayNameInput;
    if (principalId !== undefined) {
      if (typeof principalId !== 'string' || !principalId) throw new ValidationError('invalid_bot_principal');
      const principal = db.prepare('SELECT id, kind, name, status FROM principal WHERE id = ?').get(principalId) as
        | { id: string; kind: string; name: string; status: string }
        | undefined;
      if (!principal || principal.kind !== 'bot' || principal.status !== 'active') {
        throw new ValidationError('invalid_bot_principal');
      }
      const exists = db.prepare('SELECT id FROM agent_profile WHERE principal_id = ?').get(principalId);
      if (exists) throw new ValidationError('agent_profile_already_exists');
      if (!displayName) displayName = principal.name;
      db.prepare('INSERT OR IGNORE INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)')
        .run(input.workspaceId, principalId, 'member', now);
    } else {
      if (!displayName) throw new ValidationError('bot_name_required');
      principalId = `bot_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      db.prepare('INSERT INTO principal (id, kind, name, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run(principalId, 'bot', displayName, 'active', now, now);
      db.prepare('INSERT INTO membership (workspace_id, principal_id, role, created_at) VALUES (?, ?, ?, ?)')
        .run(input.workspaceId, principalId, 'member', now);
    }

    db.prepare(
      `INSERT INTO agent_profile (id, workspace_id, principal_id, display_name, adapter, skills_json, control_caps_json, claim_mode, max_attempts, enabled, config_ref, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    ).run(id, input.workspaceId, principalId, displayName, adapter, JSON.stringify(skills), JSON.stringify(controlCaps), claimMode, maxAttempts, enabled, input.configRef ?? null, now, now);

    for (const projectId of projectIds) {
      setProjectMember(db, { projectId, principalId: principalId!, role: 'editor', now: () => now });
    }

    writeProfileAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'agent_profile.created', profileId: id,
      payload: { profileId: id, principalId, displayName, adapter, claimMode, maxAttempts, projectIds }, now,
    });
  })();

  return getAgentProfileById(db, id, now)!;
}

export function updateAgentProfile(
  db: Database.Database,
  input: {
    workspaceId: string;
    profileId: string;
    actorId: string;
    expectedVersion: number;
    name?: string;
    displayName?: string;
    adapter?: string;
    skills?: unknown;
    controlCaps?: unknown;
    claimMode?: string;
    maxAttempts?: number;
    enabled?: boolean;
    configRef?: string | null;
    nowIso?: string;
  },
): AgentProfileDto {
  assertWorkspaceAdmin(db, input.workspaceId, input.actorId);
  const row = getAgentProfileRow(db, input.profileId);
  if (!row || row.workspace_id !== input.workspaceId) throw new AgentProfileNotFoundError(input.profileId);
  if (row.version !== input.expectedVersion) throw new VersionConflictError(input.profileId);
  const now = input.nowIso ?? new Date().toISOString();

  const displayNameRaw = input.displayName ?? input.name;
  const displayName = displayNameRaw !== undefined ? displayNameRaw.trim() : row.display_name;
  if (!displayName) throw new ValidationError('bot_name_required');
  const adapter = input.adapter !== undefined ? normalizeAdapter(input.adapter) : row.adapter;
  const skills = input.skills !== undefined ? normalizeSkills(input.skills) : parseSkills(row.skills_json);
  const controlCaps = normalizeControlCaps(input.controlCaps, parseControlCaps(row.control_caps_json));
  const claimMode = input.claimMode !== undefined ? normalizeClaimMode(input.claimMode) : row.claim_mode;
  const maxAttempts = input.maxAttempts !== undefined ? normalizeMaxAttempts(input.maxAttempts) : row.max_attempts;
  const enabled = input.enabled !== undefined ? (input.enabled ? 1 : 0) : row.enabled;
  const configRef = input.configRef !== undefined ? input.configRef : row.config_ref;

  db.transaction(() => {
    db.prepare(
      `UPDATE agent_profile SET display_name = ?, adapter = ?, skills_json = ?, control_caps_json = ?, claim_mode = ?, max_attempts = ?, enabled = ?, config_ref = ?, version = version + 1, updated_at = ?
       WHERE id = ? AND version = ?`,
    ).run(displayName, adapter, JSON.stringify(skills), JSON.stringify(controlCaps), claimMode, maxAttempts, enabled, configRef, now, row.id, row.version);
    writeProfileAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'agent_profile.updated', profileId: row.id,
      payload: { profileId: row.id, displayName, enabled: enabled === 1, maxAttempts }, now,
    });
  })();

  return getAgentProfileById(db, row.id, now)!;
}
