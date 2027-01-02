import { AuthorizationError } from '@comlino/base'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import { asRecord, booleanValue, optionalString, requiredText } from '../../shared/domain.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'
import type { Row } from '../../shared/prototype-state.js'
import { agentProfileToApi, agentTokenToApi } from '../../shared/serializers.js'

export class AgentStore {
  constructor(private readonly store: PrototypeStore) {}

  listProfiles(query: Record<string, unknown>): Record<string, unknown> {
    const enabled =
      query.enabled === undefined ? undefined : booleanValue(query.enabled, true)
    const profiles = this.store.db.agent_profile
      .filter((row) => row.workspace_id === this.store.workspaceId())
      .filter((row) => enabled === undefined || Boolean(row.enabled) === enabled)
      .map((row) => agentProfileToApi(this.store, row))
    return { profiles }
  }

  getProfile(profileId: string): Record<string, unknown> {
    return { profile: agentProfileToApi(this.store, this.requireProfile(profileId)) }
  }

  createProfile(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const displayName = requiredText(body.displayName ?? body.name, 'displayName')
    const timestamp = this.store.now()
    const id = `agp_${this.store.nextSequence().toString(36).padStart(8, '0')}`
    let principalId = optionalString(body.principalId)
    if (principalId) {
      if (!findById(this.store.db.principal, principalId)) {
        invalid('principalId', 'Agent 主体不存在')
      }
    } else {
      principalId = `bot_${this.store.nextSequence().toString(36).padStart(8, '0')}`
      this.store.db.principal.push({
        id: principalId,
        kind: 'bot',
        name: displayName,
        status: 'active',
        created_at: timestamp,
        updated_at: timestamp,
      })
      this.store.db.membership.push({
        workspace_id: this.store.workspaceId(),
        principal_id: principalId,
        role: 'member',
        created_at: timestamp,
      })
    }
    const adapter = optionalString(body.adapter) ?? 'external-pull'
    if (!['external-pull', 'internal'].includes(adapter)) invalid('adapter', 'Agent 适配器不合法')
    const claimMode = optionalString(body.claimMode) ?? 'manual'
    if (!['manual', 'auto_assign'].includes(claimMode)) invalid('claimMode', '领取模式不合法')
    const row: Record<string, any> = {
      id,
      workspace_id: this.store.workspaceId(),
      principal_id: principalId,
      display_name: displayName,
      adapter,
      skills_json: JSON.stringify(
        Array.isArray(body.skills) ? body.skills.map(String) : [],
      ),
      control_caps_json: JSON.stringify(
        Object.keys(asRecord(body.controlCaps)).length > 0
          ? body.controlCaps
          : { pause: true, resume: true, cancel: true },
      ),
      claim_mode: claimMode,
      max_attempts: Math.max(1, Math.min(10, Math.trunc(Number(body.maxAttempts ?? 3)))),
      enabled: booleanValue(body.enabled, true) ? 1 : 0,
      config_ref: optionalString(body.configRef) ?? null,
      last_heartbeat_at: null,
      version: 1,
      created_at: timestamp,
      updated_at: timestamp,
    }
    void actorId
    this.store.db.agent_profile.push(row)
    return { profile: agentProfileToApi(this.store, row) }
  }

  updateProfile(profileId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = this.requireProfile(profileId)
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if ('displayName' in body || 'name' in body) {
      row.display_name = requiredText(body.displayName ?? body.name, 'displayName')
    }
    if ('adapter' in body) {
      const adapter = requiredText(body.adapter, 'adapter')
      if (!['external-pull', 'internal'].includes(adapter)) invalid('adapter', 'Agent 适配器不合法')
      row.adapter = adapter
    }
    if ('skills' in body) {
      if (!Array.isArray(body.skills)) invalid('skills', '技能必须是数组')
      row.skills_json = JSON.stringify(body.skills.map(String))
    }
    if ('controlCaps' in body) {
      row.control_caps_json = JSON.stringify(asRecord(body.controlCaps))
    }
    if ('claimMode' in body) {
      const claimMode = String(body.claimMode)
      if (!['manual', 'auto_assign'].includes(claimMode)) invalid('claimMode', '领取模式不合法')
      row.claim_mode = claimMode
    }
    if ('maxAttempts' in body) {
      const maxAttempts = Math.trunc(Number(body.maxAttempts))
      if (!Number.isFinite(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
        invalid('maxAttempts', '最大重试次数必须为 1 到 10')
      }
      row.max_attempts = maxAttempts
    }
    if ('enabled' in body) row.enabled = booleanValue(body.enabled, true) ? 1 : 0
    if ('configRef' in body) row.config_ref = optionalString(body.configRef) ?? null
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    return { profile: agentProfileToApi(this.store, row) }
  }

  listTokens(profileId: string): Record<string, unknown> {
    this.requireProfile(profileId)
    const tokens = this.store.config.agentTokens
      .filter((row) => row.profile_id === profileId)
      .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
      .map(agentTokenToApi)
    return { tokens }
  }

  createToken(profileId: string, body: Record<string, unknown>): Record<string, unknown> {
    const profile = this.requireProfile(profileId)
    const name = optionalString(body.name) ?? `令牌 ${this.store.config.agentTokens.length + 1}`
    const timestamp = this.store.now()
    const sequence = this.store.nextSequence()
    const tokenValue = `cvp_${sequence.toString(36).padStart(8, '0')}_${profileId.slice(-4)}`
    const scopes = Array.isArray(body.scopes)
      ? body.scopes.map(String)
      : ['task:read', 'task:write', 'run:claim', 'run:heartbeat', 'run:report']
    const expiresAt =
      optionalString(body.expiresAt) ??
      new Date(Date.parse(timestamp) + 30 * 86_400_000).toISOString()
    const row: Row = {
      id: `tok_${sequence.toString(36).padStart(8, '0')}`,
      profile_id: profileId,
      name,
      token_hash: tokenValue,
      token_prefix: tokenValue.slice(0, 12),
      scopes_json: JSON.stringify(scopes),
      status: 'active',
      expires_at: expiresAt,
      revoked_at: null,
      last_used_at: null,
      created_at: timestamp,
    }
    this.store.config.agentTokens.push(row)
    void profile
    return { token: agentTokenToApi(row), tokenValue }
  }

  revokeToken(tokenId: string): Record<string, unknown> {
    const row = findById(this.store.config.agentTokens, tokenId)
    if (!row) notFound('Agent 令牌不存在')
    if (row.status !== 'revoked') {
      row.status = 'revoked'
      row.revoked_at = this.store.now()
    }
    return { ok: true, id: tokenId, revokedAt: row.revoked_at }
  }

  validateToken(tokenValue: string | undefined): Row | undefined {
    if (!tokenValue) return undefined
    const row = this.store.config.agentTokens.find((entry) => entry.token_hash === tokenValue)
    if (!row || row.status !== 'active') return undefined
    if (typeof row.expires_at === 'string' && row.expires_at < '2027-01-02T01:00:00.000Z') {
      return undefined
    }
    row.last_used_at = this.store.now()
    return row
  }

  requireValidToken(tokenValue: string | undefined): Row {
    const row = this.validateToken(tokenValue)
    if (!row) throw new AuthorizationError()
    return row
  }

  private requireProfile(profileId: string): Record<string, any> {
    const row = findById(this.store.db.agent_profile, profileId)
    if (!row) notFound('Agent 配置不存在')
    return row
  }
}
