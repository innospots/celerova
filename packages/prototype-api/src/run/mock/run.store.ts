import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import {
  appendActivity,
  asRecord,
  booleanValue,
  optionalString,
  requireTask,
  requiredText,
} from '../../shared/domain.js'
import { assertExpectedVersion, guardRejected, invalid, notFound } from '../../shared/errors.js'
import {
  agentProfileToApi,
  artifactToApi,
  reviewToApi,
  runEventToApi,
  runToApi,
  taskToApi,
} from '../../shared/serializers.js'
import { AgentStore } from '../../agent/mock/agent.store.js'

const ACTIVE_STATUSES = new Set(['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'])
const TERMINAL_STATUSES = new Set(['succeeded', 'failed', 'canceled', 'lost'])

function ttlSeconds(value: unknown): number {
  const parsed = Number(value ?? 60)
  if (!Number.isFinite(parsed)) invalid('ttlSeconds', '租约时长不合法')
  return Math.max(5, Math.min(600, Math.trunc(parsed)))
}

function addSeconds(iso: string, seconds: number): string {
  return new Date(Date.parse(iso) + seconds * 1000).toISOString()
}

export class RunStore {
  private readonly agents: AgentStore

  constructor(private readonly store: PrototypeStore) {
    this.agents = new AgentStore(store)
  }

  list(query: Record<string, unknown>): Record<string, unknown> {
    const status = optionalString(query.status)
    const taskId = optionalString(query.taskId)
    const profileId = optionalString(query.profileId) ?? optionalString(query.agentProfileId)
    const activeOnly =
      booleanValue(query.active, false) || query.scope === 'active'
    const rows = this.store.db.run
      .filter((row) => !status || row.status === status)
      .filter((row) => !taskId || row.task_id === taskId)
      .filter((row) => !profileId || row.agent_profile_id === profileId)
      .filter((row) => !activeOnly || ACTIVE_STATUSES.has(String(row.status)))
      .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
    const summary = {
      total: rows.length,
      active: rows.filter((row) => ACTIVE_STATUSES.has(String(row.status))).length,
      queued: rows.filter((row) => row.status === 'queued').length,
      running: rows.filter((row) => row.status === 'running').length,
      succeeded: rows.filter((row) => row.status === 'succeeded').length,
      failed: rows.filter((row) => row.status === 'failed').length,
    }
    return {
      runs: rows.map((row) => runToApi(this.store, row)),
      profiles: this.store.db.agent_profile.map((row) => agentProfileToApi(this.store, row)),
      summary,
      total: rows.length,
    }
  }

  get(runId: string): Record<string, unknown> {
    const row = this.requireRun(runId)
    return {
      run: runToApi(this.store, row),
      events: this.store.db.run_event
        .filter((event) => event.run_id === runId)
        .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))
        .map(runEventToApi),
    }
  }

  context(runId: string): Record<string, unknown> {
    const row = this.requireRun(runId)
    const task = findById(this.store.db.task, row.task_id)
    const profile = findById(this.store.db.agent_profile, row.agent_profile_id)
    return {
      run: runToApi(this.store, row),
      task: task ? taskToApi(this.store, task) : undefined,
      agentProfile: profile ? agentProfileToApi(this.store, profile) : undefined,
      events: this.store.db.run_event
        .filter((event) => event.run_id === runId)
        .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))
        .map(runEventToApi),
    }
  }

  claim(runId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = this.requireRun(runId)
    this.checkTokenIfProvided(body)
    if (row.status !== 'queued') {
      guardRejected(`运行状态 ${String(row.status)} 不可领取`)
    }
    const leaseToken = this.claimRow(row, body)
    return {
      ok: true,
      run: runToApi(this.store, row),
      leaseToken,
    }
  }

  claimNext(body: Record<string, unknown>): Record<string, unknown> {
    const token = this.checkTokenIfProvided(body)
    const profileId =
      optionalString(body.agentProfileId) ??
      optionalString(body.profileId) ??
      (token ? optionalString(token.profile_id) : undefined)
    const candidate = this.store.db.run
      .filter((row) => row.status === 'queued')
      .filter((row) => !profileId || row.agent_profile_id === profileId)
      .sort((left, right) => {
        const priority = (row: Record<string, any>): number => {
          const task = findById(this.store.db.task, row.task_id)
          return task?.priority === 'urgent' ? 0 : task?.priority === 'high' ? 1 : 2
        }
        return (
          priority(left) - priority(right) ||
          String(left.created_at).localeCompare(String(right.created_at))
        )
      })[0]
    if (!candidate) return { ok: true, claimed: false, run: undefined }
    const leaseToken = this.claimRow(candidate, body)
    return { ok: true, claimed: true, run: runToApi(this.store, candidate), leaseToken }
  }

  claimForAgent(body: Record<string, unknown>): Record<string, unknown> {
    const token = this.checkTokenIfProvided(body)
    const profileId =
      optionalString(body.agentProfileId) ??
      optionalString(body.profileId) ??
      (token ? optionalString(token.profile_id) : undefined)
    if (profileId) this.agents.getProfile(profileId)
    const candidate = this.store.db.run
      .filter((row) => row.status === 'queued')
      .filter((row) => !profileId || row.agent_profile_id === profileId)
      .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))[0]
    if (!candidate) return { ok: true, claimed: false }
    const leaseToken = this.claimRow(candidate, body)
    return { ok: true, claimed: true, run: runToApi(this.store, candidate), leaseToken }
  }

  heartbeat(runId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = this.requireRun(runId)
    if (['queued', 'succeeded', 'failed', 'canceled', 'lost'].includes(String(row.status))) {
      guardRejected(`运行状态 ${String(row.status)} 不接受心跳`)
    }
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const leaseToken = optionalString(body.leaseToken)
    if (row.lease_token && leaseToken && leaseToken !== row.lease_token) {
      guardRejected('运行租约已失效')
    }
    const timestamp = this.store.now()
    if ('progress' in body) {
      const progress = Number(body.progress)
      if (!Number.isFinite(progress) || progress < 0 || progress > 100) {
        invalid('progress', '进度必须在 0 到 100 之间')
      }
      row.progress = progress
    }
    if ('step' in body) row.step = optionalString(body.step) ?? null
    if ('message' in body || 'lastMessage' in body) {
      row.last_message = optionalString(body.message ?? body.lastMessage) ?? ''
    }
    row.last_heartbeat_at = timestamp
    if (row.lease_token) {
      row.lease_expires_at = addSeconds(timestamp, ttlSeconds(body.ttlSeconds))
    }
    row.updated_at = timestamp
    row.version = Number(row.version ?? 1) + 1
    const profile = findById(this.store.db.agent_profile, row.agent_profile_id)
    if (profile) {
      profile.last_heartbeat_at = timestamp
      profile.updated_at = timestamp
    }
    return { run: runToApi(this.store, row) }
  }

  appendEvent(runId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = this.requireRun(runId)
    const eventKey = optionalString(body.eventId)
    if (eventKey) {
      const existing = this.store.db.run_event.find(
        (event) => event.run_id === runId && event.event_id === eventKey,
      )
      if (existing) return { ok: true, duplicate: true, eventId: existing.event_id }
    }
    const timestamp = this.store.now()
    const sequence = this.store.nextSequence()
    const event = {
      id: `evt_${sequence.toString(36).padStart(8, '0')}`,
      run_id: runId,
      attempt: Number(row.attempt ?? 1),
      event_id: eventKey ?? `evt_${sequence.toString(36).padStart(8, '0')}`,
      type: optionalString(body.type) ?? 'log',
      level: optionalString(body.level) ?? 'info',
      message: optionalString(body.message) ?? '',
      payload_json: JSON.stringify(asRecord(body.payload)),
      is_stale: 0,
      created_at: timestamp,
    }
    this.store.db.run_event.push(event)
    if (event.message) row.last_message = event.message
    if ('progress' in body) {
      const progress = Number(body.progress)
      if (Number.isFinite(progress)) row.progress = Math.max(0, Math.min(100, progress))
    }
    row.last_heartbeat_at = timestamp
    row.updated_at = timestamp
    return { ok: true, eventId: event.event_id }
  }

  report(runId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = this.requireRun(runId)
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if (TERMINAL_STATUSES.has(String(row.status))) guardRejected('运行已结束，不能重复提交报告')
    const rawOutcome = String(body.status ?? body.outcome ?? 'succeeded')
    const normalized =
      ['success', 'succeeded', 'completed', 'done'].includes(rawOutcome)
        ? 'succeeded'
        : ['failure', 'failed', 'error'].includes(rawOutcome)
          ? 'failed'
          : ['canceled', 'cancelled'].includes(rawOutcome)
            ? 'canceled'
            : rawOutcome === 'waiting_input' || rawOutcome === 'waiting_approval'
              ? rawOutcome
              : ''
    if (!normalized) invalid('status', '运行报告状态不合法')
    const timestamp = this.store.now()
    row.status = normalized
    row.last_message = optionalString(body.message ?? body.summary) ?? row.last_message
    if ('progress' in body) {
      const progress = Number(body.progress)
      if (Number.isFinite(progress)) row.progress = Math.max(0, Math.min(100, progress))
    }
    if (normalized === 'succeeded' && row.progress === null) row.progress = 100
    if (TERMINAL_STATUSES.has(normalized)) {
      row.ended_at = timestamp
      row.lease_token = null
      row.lease_expires_at = null
    } else {
      row.last_heartbeat_at = timestamp
      row.lease_expires_at = addSeconds(timestamp, ttlSeconds(body.ttlSeconds))
    }
    row.updated_at = timestamp
    row.version = Number(row.version ?? 1) + 1
    this.store.db.run_event.push({
      id: `evt_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      run_id: runId,
      attempt: Number(row.attempt ?? 1),
      event_id: `report_${row.id}_${row.version}`,
      type: 'report',
      level: normalized === 'failed' ? 'error' : 'info',
      message: row.last_message || `运行报告：${normalized}`,
      payload_json: JSON.stringify({
        status: normalized,
        progress: row.progress,
        summary: body.summary,
      }),
      is_stale: 0,
      created_at: timestamp,
    })
    let artifact: Record<string, any> | undefined
    let review: Record<string, any> | undefined
    const artifactInput = asRecord(body.artifact)
    if (Object.keys(artifactInput).length > 0 && normalized === 'succeeded') {
      const sequence = this.store.nextSequence()
      artifact = {
        id: `art_${sequence.toString(36).padStart(8, '0')}`,
        workspace_id: row.workspace_id,
        task_id: row.task_id,
        artifact_version:
          this.store.db.artifact.filter((entry) => entry.task_id === row.task_id).length + 1,
        title: optionalString(artifactInput.title) ?? '运行交付物',
        summary: optionalString(artifactInput.summary) ?? row.last_message,
        links_json: JSON.stringify(
          Array.isArray(artifactInput.links) ? artifactInput.links.map(String) : [],
        ),
        run_id: runId,
        submitted_by: row.bot_principal_id,
        created_at: timestamp,
      }
      this.store.db.artifact.push(artifact)
      if (booleanValue(body.requestReview, false) || body.requestReview === true) {
        review = {
          id: `rev_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
          workspace_id: row.workspace_id,
          task_id: row.task_id,
          artifact_id: artifact.id,
          artifact_version: artifact.artifact_version,
          run_id: runId,
          criteria: optionalString(body.reviewCriteria) ?? '请核对运行交付物是否满足验收标准',
          reviewer_id: optionalString(body.reviewerId) ?? null,
          status: 'pending',
          decision: null,
          review_note: '',
          decided_by: null,
          created_by: row.bot_principal_id,
          created_at: timestamp,
          updated_at: timestamp,
          decided_at: null,
          version: 1,
        }
        this.store.db.review.push(review)
      }
    }
    appendActivity(this.store, String(row.task_id), 'run.reported', String(row.bot_principal_id), {
      runId,
      status: normalized,
      artifactId: artifact?.id,
    })
    return {
      run: runToApi(this.store, row),
      ...(artifact ? { artifact: artifactToApi(artifact) } : {}),
      ...(review ? { review: reviewToApi(this.store, review) } : {}),
    }
  }

  control(runId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = this.requireRun(runId)
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const action = requiredText(body.action ?? body.control ?? body.type, 'action')
    const timestamp = this.store.now()
    if (action === 'pause') {
      if (!['queued', 'running', 'waiting_input', 'waiting_approval'].includes(String(row.status))) {
        guardRejected('当前运行状态不可暂停')
      }
      row.status = 'paused'
      row.last_message = optionalString(body.reason) ?? row.last_message
    } else if (action === 'resume' || action === 'takeover') {
      if (!['paused', 'waiting_input', 'waiting_approval', 'running'].includes(String(row.status))) {
        guardRejected('当前运行状态不可继续')
      }
      row.status = 'running'
      row.lease_token = `lease_${this.store.nextSequence().toString(36).padStart(8, '0')}`
      row.lease_expires_at = addSeconds(timestamp, ttlSeconds(body.ttlSeconds))
      row.last_heartbeat_at = timestamp
      row.ended_at = null
    } else if (action === 'cancel') {
      if (TERMINAL_STATUSES.has(String(row.status))) guardRejected('运行已结束')
      row.status = 'canceled'
      row.lease_token = null
      row.lease_expires_at = null
      row.ended_at = timestamp
      row.last_message = optionalString(body.reason) ?? '运行已取消'
    } else if (action === 'retry') {
      if (!['failed', 'canceled', 'lost'].includes(String(row.status))) {
        guardRejected('只有失败、取消或丢失的运行可以重试')
      }
      const nextAttempt = Number(row.attempt ?? 1) + 1
      if (nextAttempt > Number(row.max_attempts ?? 3)) guardRejected('已达到最大重试次数')
      row.status = 'queued'
      row.attempt = nextAttempt
      row.lease_token = null
      row.lease_expires_at = null
      row.ended_at = null
      row.last_heartbeat_at = null
      row.last_message = '等待重新领取'
    } else {
      invalid('action', `不支持的控制动作：${action}`)
    }
    row.updated_at = timestamp
    row.version = Number(row.version ?? 1) + 1
    this.store.db.run_event.push({
      id: `evt_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      run_id: runId,
      attempt: Number(row.attempt ?? 1),
      event_id: `control_${row.id}_${row.version}`,
      type: 'control',
      level: 'info',
      message: `控制动作：${action}`,
      payload_json: JSON.stringify({ action, status: row.status }),
      is_stale: 0,
      created_at: timestamp,
    })
    return { run: runToApi(this.store, row) }
  }

  listForTask(taskId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const runs = this.store.db.run
      .filter((row) => row.task_id === taskId)
      .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
      .map((row) => runToApi(this.store, row))
    const profileIds = new Set(runs.map((run) => run.agentProfileId))
    const profiles = this.store.db.agent_profile
      .filter((profile) => profileIds.has(profile.id))
      .map((profile) => agentProfileToApi(this.store, profile))
    return {
      runs,
      profiles,
      summary: {
        total: runs.length,
        active: runs.filter((run) => ACTIVE_STATUSES.has(String(run.status))).length,
      },
    }
  }

  startForTask(
    taskId: string,
    actorId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    const task = requireTask(this.store, taskId)
    this.checkTokenIfProvided(body)
    const requestedProfileId =
      optionalString(body.agentProfileId) ?? optionalString(body.profileId)
    const profile = requestedProfileId
      ? findById(this.store.db.agent_profile, requestedProfileId)
      : this.store.db.agent_profile.find((row) => Boolean(row.enabled))
    if (!profile) notFound('Agent 配置不存在')
    if (!profile.enabled) guardRejected('Agent 当前已停用')
    const timestamp = this.store.now()
    const sequence = this.store.nextSequence()
    const row: Record<string, any> = {
      id: `run_${sequence.toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      task_id: taskId,
      agent_profile_id: profile.id,
      bot_principal_id: profile.principal_id,
      status: 'queued',
      attempt: 1,
      max_attempts: Number(profile.max_attempts ?? 3),
      lease_token: null,
      lease_expires_at: null,
      progress: 0,
      step: null,
      last_heartbeat_at: null,
      started_at: null,
      ended_at: null,
      last_message: optionalString(body.message) ?? '运行已排队，等待 Agent 领取',
      triggered_by: actorId,
      version: 1,
      created_at: timestamp,
      updated_at: timestamp,
    }
    this.store.db.run.push(row)
    this.store.db.run_event.push({
      id: `evt_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      run_id: row.id,
      attempt: 1,
      event_id: `created_${row.id}`,
      type: 'status',
      level: 'info',
      message: 'Run 已排队创建',
      payload_json: JSON.stringify({ status: 'queued' }),
      is_stale: 0,
      created_at: timestamp,
    })
    appendActivity(this.store, taskId, 'run.created', actorId, {
      runId: row.id,
      agentProfileId: profile.id,
    })
    void task
    return { run: runToApi(this.store, row) }
  }

  private claimRow(row: Record<string, any>, body: Record<string, unknown>): string {
    const timestamp = this.store.now()
    const sequence = this.store.nextSequence()
    const leaseToken = `lease_${sequence.toString(36).padStart(8, '0')}`
    row.status = 'running'
    row.attempt = Number(row.attempt ?? 1)
    row.lease_token = leaseToken
    row.lease_expires_at = addSeconds(timestamp, ttlSeconds(body.ttlSeconds))
    row.started_at = row.started_at ?? timestamp
    row.last_heartbeat_at = timestamp
    row.last_message = 'Agent 已领取运行'
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = timestamp
    this.store.db.run_event.push({
      id: `evt_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      run_id: row.id,
      attempt: row.attempt,
      event_id: `claim_${row.id}_${row.version}`,
      type: 'status',
      level: 'info',
      message: 'Run 已被领用进入执行',
      payload_json: JSON.stringify({ status: 'running', attempt: row.attempt }),
      is_stale: 0,
      created_at: timestamp,
    })
    return leaseToken
  }

  private checkTokenIfProvided(body: Record<string, unknown>): Record<string, any> | undefined {
    const tokenValue = optionalString(body.token) ?? optionalString(body.tokenValue)
    if (!tokenValue) return undefined
    return this.agents.requireValidToken(tokenValue)
  }

  private requireRun(runId: string): Record<string, any> {
    const row = findById(this.store.db.run, runId)
    if (!row) notFound('运行记录不存在')
    return row
  }
}
