import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

import { AgentProfileNotFoundError, BotTokenNotFoundError, PermissionDeniedError, ValidationError } from './errors';
import { getAgentProfileRow } from './agent-profile-store';
import { getWorkspaceRole } from './organization-store';

export const BOT_TOKEN_SCOPES = ['run.claim', 'run.heartbeat', 'run.events', 'run.report'] as const;
export type BotTokenScope = (typeof BOT_TOKEN_SCOPES)[number];

export interface BotTokenTableRow {
  id: string;
  workspace_id: string;
  principal_id: string;
  agent_profile_id: string;
  name: string;
  token_hash: string;
  token_prefix: string;
  scopes_json: string;
  status: string;
  expires_at: string | null;
  last_used_at: string | null;
  created_by: string;
  created_at: string;
  revoked_at: string | null;
}

export interface BotTokenDto {
  id: string;
  workspaceId: string;
  principalId: string;
  agentProfileId: string;
  name: string;
  tokenPrefix: string;
  scopes: string[];
  status: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdBy: string;
  createdAt: string;
  revokedAt: string | null;
}

export interface BotTokenAuthContext {
  tokenId: string;
  principalId: string;
  workspaceId: string;
  scopes: string[];
}

function hashSecret(secret: string): string {
  return createHash('sha256').update(secret).digest('hex');
}

export function botTokenToApi(row: BotTokenTableRow): BotTokenDto {
  let scopes: string[] = [];
  try {
    const parsed: unknown = JSON.parse(row.scopes_json);
    if (Array.isArray(parsed)) scopes = parsed.filter((s): s is string => typeof s === 'string');
  } catch {
    scopes = [];
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    principalId: row.principal_id,
    agentProfileId: row.agent_profile_id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    scopes,
    status: row.status,
    expiresAt: row.expires_at,
    lastUsedAt: row.last_used_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  };
}

function assertAdmin(db: Database.Database, workspaceId: string, actorId: string): void {
  const role = getWorkspaceRole(db, actorId, workspaceId);
  if (role !== 'owner' && role !== 'admin') throw new PermissionDeniedError('workspace_admin_required');
}

function writeTokenAudit(
  db: Database.Database,
  input: { workspaceId: string; actorId: string; action: string; tokenId: string; payload: Record<string, unknown>; now: string },
): void {
  db.prepare(
    'INSERT INTO audit_event (id, workspace_id, actor_id, actor_kind, action, resource_type, resource_id, payload_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(randomUUID(), input.workspaceId, input.actorId, 'user', input.action, 'bot_api_token', input.tokenId, JSON.stringify(input.payload), input.now);
  db.prepare('INSERT INTO outbox (id, topic, payload_json, created_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), input.action, JSON.stringify({ ...input.payload, actorId: input.actorId }), input.now);
}

function normalizeScopes(value: unknown): string[] {
  if (value === undefined) return [...BOT_TOKEN_SCOPES];
  if (!Array.isArray(value) || value.length === 0) throw new ValidationError('invalid_token_scopes');
  const deduped: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !(BOT_TOKEN_SCOPES as readonly string[]).includes(item)) {
      throw new ValidationError('invalid_token_scopes');
    }
    if (!deduped.includes(item)) deduped.push(item);
  }
  return deduped;
}

export function issueBotToken(
  db: Database.Database,
  input: {
    workspaceId: string; actorId: string; profileId: string;
    name?: string; scopes?: string[]; ttlDays?: number; nowIso?: string;
  },
): { token: BotTokenDto; secret: string } {
  assertAdmin(db, input.workspaceId, input.actorId);
  const profile = getAgentProfileRow(db, input.profileId);
  if (!profile || profile.workspace_id !== input.workspaceId) throw new AgentProfileNotFoundError(input.profileId);
  const principal = db.prepare('SELECT kind, status FROM principal WHERE id = ?').get(profile.principal_id) as { kind: string; status: string } | undefined;
  if (!principal || principal.kind !== 'bot' || principal.status !== 'active') throw new ValidationError('invalid_bot_principal');

  const name = input.name === undefined ? '默认执行凭证' : input.name.trim();
  if (!name || name.length > 60) throw new ValidationError('invalid_token_name');
  const scopes = normalizeScopes(input.scopes);
  if (input.ttlDays !== undefined && (typeof input.ttlDays !== 'number' || !Number.isInteger(input.ttlDays) || input.ttlDays < 1 || input.ttlDays > 365)) {
    throw new ValidationError('invalid_token_ttl');
  }

  const now = input.nowIso ?? new Date().toISOString();
  const secret = `celbot_${randomBytes(24).toString('hex')}`;
  const id = `btok_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const expiresAt = input.ttlDays !== undefined ? new Date(Date.parse(now) + input.ttlDays * 86_400_000).toISOString() : null;

  db.transaction(() => {
    db.prepare(
      `INSERT INTO bot_api_token (id, workspace_id, principal_id, agent_profile_id, name, token_hash, token_prefix, scopes_json, status, expires_at, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
    ).run(id, input.workspaceId, profile.principal_id, profile.id, name, hashSecret(secret), secret.slice(0, 12), JSON.stringify(scopes), expiresAt, input.actorId, now);
    writeTokenAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'bot_token.issued', tokenId: id,
      payload: { tokenId: id, profileId: profile.id, tokenPrefix: secret.slice(0, 12), scopes, expiresAt }, now,
    });
  })();

  const row = db.prepare('SELECT * FROM bot_api_token WHERE id = ?').get(id) as BotTokenTableRow;
  return { token: botTokenToApi(row), secret };
}

export function listBotTokens(
  db: Database.Database,
  input: { workspaceId: string; profileId?: string },
): BotTokenDto[] {
  const rows = input.profileId
    ? (db.prepare('SELECT * FROM bot_api_token WHERE workspace_id = ? AND agent_profile_id = ? ORDER BY created_at DESC, rowid DESC').all(input.workspaceId, input.profileId) as BotTokenTableRow[])
    : (db.prepare('SELECT * FROM bot_api_token WHERE workspace_id = ? ORDER BY created_at DESC, rowid DESC').all(input.workspaceId) as BotTokenTableRow[]);
  return rows.map(botTokenToApi);
}

export function revokeBotToken(
  db: Database.Database,
  input: { workspaceId: string; tokenId: string; actorId: string; nowIso?: string },
): BotTokenDto {
  assertAdmin(db, input.workspaceId, input.actorId);
  const row = db.prepare('SELECT * FROM bot_api_token WHERE id = ? AND workspace_id = ?').get(input.tokenId, input.workspaceId) as BotTokenTableRow | undefined;
  if (!row) throw new BotTokenNotFoundError(input.tokenId);
  if (row.status === 'revoked') return botTokenToApi(row);

  const now = input.nowIso ?? new Date().toISOString();
  db.transaction(() => {
    db.prepare("UPDATE bot_api_token SET status = 'revoked', revoked_at = ? WHERE id = ? AND status = 'active'").run(now, row.id);
    writeTokenAudit(db, {
      workspaceId: input.workspaceId, actorId: input.actorId, action: 'bot_token.revoked', tokenId: row.id,
      payload: { tokenId: row.id, tokenPrefix: row.token_prefix }, now,
    });
  })();
  return botTokenToApi(db.prepare('SELECT * FROM bot_api_token WHERE id = ?').get(row.id) as BotTokenTableRow);
}

export function authenticateBotToken(
  db: Database.Database,
  rawSecret: string,
  nowIso?: string,
): BotTokenAuthContext | null {
  if (typeof rawSecret !== 'string' || !rawSecret.trim()) return null;
  const now = nowIso ?? new Date().toISOString();
  const row = db.prepare('SELECT * FROM bot_api_token WHERE token_hash = ?').get(hashSecret(rawSecret.trim())) as BotTokenTableRow | undefined;
  if (!row || row.status !== 'active') return null;
  if (row.expires_at !== null && row.expires_at <= now) return null;

  const principal = db.prepare("SELECT id FROM principal WHERE id = ? AND kind = 'bot' AND status = 'active'").get(row.principal_id) as { id: string } | undefined;
  if (!principal || !getWorkspaceRole(db, row.principal_id, row.workspace_id)) return null;

  db.prepare('UPDATE bot_api_token SET last_used_at = ? WHERE id = ?').run(now, row.id);
  const dto = botTokenToApi(row);
  return { tokenId: row.id, principalId: row.principal_id, workspaceId: row.workspace_id, scopes: dto.scopes };
}
