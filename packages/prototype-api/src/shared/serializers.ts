import type { PrototypeStore } from './prototype-store.js'
import { parseJsonArray, parseJsonField, parseJsonObject, type Row } from './prototype-state.js'

export function parseTaskData(row: Row): Record<string, unknown> {
  return parseJsonObject(row.data_json)
}

export function taskToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const custom = parseTaskData(row)
  const dueDate =
    (typeof row.due_day === 'string' && row.due_day) ||
    (typeof custom.endDate === 'string' ? custom.endDate : null)
  const startDate =
    (typeof row.start_day === 'string' && row.start_day) ||
    (typeof custom.startDate === 'string' ? custom.startDate : null)
  return {
    ...custom,
    id: row.id,
    title: row.title,
    code: row.code ?? row.id,
    description: row.description ?? '',
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    typeId: row.type_id,
    statusId: row.status_id,
    statusCategory: row.status_category,
    priority: row.priority,
    estimate: row.estimate ?? null,
    assigneeId: row.assignee_id ?? null,
    executorId: row.assignee_id ?? null,
    ownerId: row.owner_id ?? null,
    dueDate,
    startDate,
    endDate: dueDate,
    version: Number(row.version ?? 1),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at ?? row.updated_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at ?? null,
    archivedAt: row.archived_at ?? null,
    parentId: row.parent_id ?? null,
    labelIds: store.db.task_label
      .filter((entry) => entry.task_id === row.id)
      .map((entry) => String(entry.label_id)),
  }
}

export function projectToApi(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    ownerId: row.owner_id,
    visibility: row.visibility,
    productLine: row.product_line ?? null,
    status: row.status,
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function memberToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const membership = store.db.membership.find((entry) => entry.principal_id === row.id)
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    role: membership?.role ?? row.role ?? 'member',
    email: row.email ?? `${String(row.id)}@celerova.local`,
    username: row.username ?? String(row.id),
    status: row.status ?? 'active',
    createdAt: row.created_at,
  }
}

export function labelToApi(store: PrototypeStore, row: Row, includeCount = true): Record<string, unknown> {
  const taskCount = store.db.task_label.filter((entry) => entry.label_id === row.id).length
  return {
    id: row.id,
    labelId: row.id,
    name: row.name,
    label: row.name,
    colorToken: row.color_token,
    lifecycle: row.lifecycle,
    version: Number(row.version ?? 1),
    ...(includeCount ? { taskCount } : {}),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function fieldToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const options = store.db.field_option
    .filter((option) => option.field_id === row.id)
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0))
  return {
    fieldId: row.id,
    id: row.id,
    key: row.key,
    name: row.label,
    label: row.label,
    description: row.description ?? '',
    valueType: row.value_type,
    cardinality: row.cardinality,
    scope: row.scope,
    lifecycle: row.lifecycle,
    status: row.lifecycle,
    defaultValue: parseJsonField(row.default_value_json, null),
    settings: parseJsonObject(row.settings_json),
    capabilities: parseJsonObject(row.capabilities_json),
    options: options.map((opt) => ({
      optionId: opt.id,
      id: opt.id,
      value: opt.value,
      label: opt.label,
      colorToken: opt.color_token,
      order: Number(opt.sort_order ?? 0),
      sortOrder: Number(opt.sort_order ?? 0),
      active: opt.active === 1 || opt.active === true,
    })),
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function milestoneSummary(store: PrototypeStore, milestoneId: string): Record<string, unknown> {
  const links = store.db.milestone_task.filter((entry) => entry.milestone_id === milestoneId)
  const seen = new Set<string>()
  const rows = links
    .map((link) => {
      const task = store.db.task.find((entry) => entry.id === link.task_id)
      return task && task.archived_at === null ? { link, task } : undefined
    })
    .filter((entry): entry is { link: Row; task: Row } => Boolean(entry))
    .filter(({ task }) => {
      const taskId = String(task.id)
      if (seen.has(taskId)) return false
      seen.add(taskId)
      return true
    })
  const effective = rows.filter(
    ({ link, task }) =>
      !(task.status_category === 'canceled' && Boolean(link.exempted)),
  )
  const done = effective.filter(({ task }) => task.status_category === 'done').length
  const blocked = effective.filter(({ task }) => task.status_category === 'blocked').length
  const total = rows.length
  const completionRate = effective.length === 0 ? null : done / effective.length
  const byCategory: Record<string, number> = {
    todo: 0,
    active: 0,
    waiting: 0,
    review: 0,
    blocked: 0,
    done: 0,
    canceled: 0,
  }
  for (const { task } of effective) {
    const category = String(task.status_category)
    byCategory[category] = (byCategory[category] ?? 0) + 1
  }
  const reference = Date.parse('2027-01-02T00:00:00.000Z')
  const unfinished = effective.filter(
    ({ task }) => task.status_category !== 'done' && task.status_category !== 'canceled',
  )
  const overdue = unfinished.filter(({ task }) => {
    const due = task.due_day ?? parseTaskData(task).endDate
    return typeof due === 'string' && Number.isFinite(Date.parse(due)) && Date.parse(due) < reference
  }).length
  const unscheduled = unfinished.filter(
    ({ task }) => !task.due_day && !parseTaskData(task).endDate,
  ).length
  const unexemptedCanceled = rows.filter(
    ({ link, task }) => task.status_category === 'canceled' && !link.exempted,
  ).length
  const remainingRequired = rows.filter(
    ({ link, task }) =>
      Boolean(link.required) &&
      task.status_category !== 'done' &&
      !(task.status_category === 'canceled' && Boolean(link.exempted)),
  ).length
  const estimates = effective
    .map(({ task }) =>
      task.estimate === null || task.estimate === undefined ? null : Number(task.estimate),
    )
    .filter((value): value is number => value !== null && Number.isFinite(value))
  return {
    totalCount: total,
    effectiveTotal: effective.length,
    completedCount: done,
    completionRate,
    byCategory,
    overdueCount: overdue,
    unscheduledCount: unscheduled,
    unexemptedCanceledCount: unexemptedCanceled,
    remainingRequiredCount: remainingRequired,
    estimatedCount: estimates.length,
    unestimatedCount: effective.length - estimates.length,
    estimateSum: estimates.length === 0 ? null : estimates.reduce((sum, value) => sum + value, 0),
    total,
    done,
    blocked,
    requiredTotal: links.filter((link) => link.required === 1).length,
    requiredDone: rows.filter(
      ({ link, task }) => Boolean(link.required) && task.status_category === 'done',
    ).length,
  }
}

export function milestoneToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const summary = milestoneSummary(store, String(row.id))
  const blocked = Number(summary.blocked ?? 0)
  const lifecycle = String(row.lifecycle ?? 'not_started')
  const targetDay = typeof row.target_day === 'string' ? row.target_day : null
  const todayDay = '2027-01-02'
  const isTargetOverdue =
    targetDay !== null &&
    targetDay < todayDay &&
    lifecycle !== 'achieved' &&
    lifecycle !== 'canceled'
  const reasons: string[] = []
  let level = 'normal'
  if (lifecycle !== 'achieved' && lifecycle !== 'canceled') {
    if (blocked > 0) {
      level = 'blocked'
      reasons.push(`blocked_tasks:${blocked}`)
    } else if (Number(summary.overdueCount ?? 0) > 0 || isTargetOverdue) {
      level = 'overdue'
      if (Number(summary.overdueCount ?? 0) > 0) {
        reasons.push(`overdue_tasks:${summary.overdueCount}`)
      }
      if (isTargetOverdue) reasons.push('milestone_target_overdue')
    } else if (Number(summary.unexemptedCanceledCount ?? 0) > 0) {
      level = 'risk'
      reasons.push(`unexempted_canceled_tasks:${summary.unexemptedCanceledCount}`)
    } else if (targetDay !== null && Number(summary.remainingRequiredCount ?? 0) > 0) {
      const diffDays = Math.round(
        (Date.parse(`${targetDay}T00:00:00.000Z`) -
          Date.parse(`${todayDay}T00:00:00.000Z`)) /
          86_400_000,
      )
      if (diffDays >= 0 && diffDays <= 7) {
        level = 'risk'
        reasons.push('target_date_within_7_days')
      }
    }
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    title: row.title,
    goal: row.goal ?? '',
    ownerId: row.owner_id ?? null,
    targetDate: row.target_day ?? null,
    targetDay: row.target_day ?? null,
    lifecycle: row.lifecycle,
    acceptanceCriteria: row.acceptance_criteria ?? '',
    acceptanceMode: row.acceptance_mode,
    membershipMode: row.membership_mode,
    acceptanceVersion: Number(row.acceptance_version ?? 1),
    acceptanceSnapshot: parseJsonField(row.acceptance_snapshot_json, null),
    version: Number(row.version ?? 1),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    archivedAt: row.archived_at ?? null,
    summary,
    health: {
      level,
      reasons,
      isTargetOverdue,
    },
  }
}

export function savedQueryToApi(row: Row, actorId: string): Record<string, unknown> {
  return {
    id: row.id,
    queryId: row.id,
    name: row.name,
    icon: row.icon ?? null,
    ownerId: row.owner_id,
    share: row.share,
    projectIds: parseJsonArray<string>(row.project_ids_json),
    filter: parseJsonField(row.filter_json, null),
    sort: parseJsonArray(row.sort_json),
    groupBy: parseJsonArray<string>(row.group_by_json),
    defaultView: row.default_view,
    viewType: row.default_view,
    layout: parseJsonObject(row.layout_json),
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    health: { valid: true, issues: [] },
    canEdit: row.owner_id === actorId,
    scope: { workspaceId: row.workspace_id, projectIds: parseJsonArray<string>(row.project_ids_json) },
  }
}

export function notificationToApi(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    recipientId: row.recipient_id,
    kind: row.kind,
    title: row.title,
    body: row.body,
    taskId: row.task_id ?? null,
    actorId: row.actor_id ?? null,
    dedupeKey: row.dedupe_key,
    aggregateCount: Number(row.aggregate_count ?? 1),
    readAt: row.read_at ?? null,
    snoozedUntil: row.snoozed_until ?? null,
    read: Boolean(row.read_at),
    lastEventAt: row.last_event_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function commentToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const author = store.db.principal.find((principal) => principal.id === row.created_by)
  const mentions = store.db.comment_mention
    .filter((mention) => mention.comment_id === row.id)
    .map((mention) => String(mention.principal_id))
  return {
    id: row.id,
    taskId: row.task_id,
    parentCommentId: row.parent_comment_id ?? null,
    body: row.deleted_at ? '' : row.body,
    kind: row.kind ?? 'user',
    createdBy: row.created_by,
    authorName: author?.name ?? row.created_by,
    mentionPrincipalIds: mentions,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    editedAt: row.edited_at ?? null,
    deleted: Boolean(row.deleted_at),
    version: Number(row.version ?? 1),
    replies: [],
  }
}

export function activityToApi(row: Row): Record<string, unknown> {
  const payload = parseJsonObject(row.payload_json)
  return {
    id: row.id,
    taskId: row.task_id,
    kind: row.kind,
    actorId: payload.actorId ?? row.actor_id ?? null,
    payload,
    createdAt: row.created_at,
  }
}

export function relationToApi(row: Row): Record<string, unknown> {
  return {
    relationId: row.id,
    id: row.id,
    sourceTaskId: row.source_task_id,
    targetTaskId: row.target_task_id,
    type: row.type,
    relationVersion: Number(row.version ?? 1),
    version: Number(row.version ?? 1),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
  }
}

export function enrichedRelationToApi(
  store: PrototypeStore,
  row: Row,
  currentTaskId: string,
): Record<string, unknown> {
  const isSource = row.source_task_id === currentTaskId
  const otherTask = store.db.task.find(
    (task) => task.id === (isSource ? row.target_task_id : row.source_task_id),
  )
  return {
    relationId: row.id,
    relationVersion: Number(row.version ?? 1),
    type: row.type,
    taskId: otherTask?.id ?? (isSource ? row.target_task_id : row.source_task_id),
    code: otherTask?.code ?? otherTask?.id ?? null,
    title: otherTask?.title ?? '',
    statusCategory: otherTask?.status_category ?? 'todo',
  }
}

export function commentTreeToApi(store: PrototypeStore, taskId: string): Record<string, unknown>[] {
  const rows = store.db.comment.filter((row) => row.task_id === taskId)
  const nodes = new Map<string, Record<string, unknown>>()
  for (const row of rows) {
    nodes.set(String(row.id), commentToApi(store, row))
  }
  const roots: Record<string, unknown>[] = []
  for (const node of nodes.values()) {
    const parentId = node.parentCommentId
    if (typeof parentId === 'string' && nodes.has(parentId)) {
      const parent = nodes.get(parentId)!
      ;(parent.replies as Record<string, unknown>[]).push(node)
    } else {
      roots.push(node)
    }
  }
  return roots
}

export function notificationCounts(
  store: PrototypeStore,
  actorId: string,
  visibleRows?: Row[],
): Record<string, unknown> {
  const kinds = ['mention', 'feedback', 'review', 'overdue_blocked', 'failure'] as const
  const rows =
    visibleRows ?? store.db.notification.filter((row) => row.recipient_id === actorId)
  const byCategory: Record<string, { total: number; unread: number }> = {}
  for (const kind of kinds) {
    const list = rows.filter((row) => row.kind === kind)
    byCategory[kind] = {
      total: list.length,
      unread: list.filter((row) => !row.read_at).length,
    }
  }
  return {
    all: {
      total: rows.length,
      unread: rows.filter((row) => !row.read_at).length,
    },
    byCategory,
  }
}

export function agentTokenToApi(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    profileId: row.profile_id,
    name: row.name,
    tokenPrefix: row.token_prefix,
    scopes: parseJsonArray(row.scopes_json),
    status: row.status,
    expiresAt: row.expires_at ?? null,
    revokedAt: row.revoked_at ?? null,
    lastUsedAt: row.last_used_at ?? null,
    createdAt: row.created_at,
  }
}

export function artifactToApi(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    taskId: row.task_id,
    artifactVersion: Number(row.artifact_version ?? 1),
    title: row.title,
    summary: row.summary ?? '',
    links: parseJsonArray<string>(row.links_json),
    runId: row.run_id ?? null,
    submittedBy: row.submitted_by ?? null,
    createdAt: row.created_at,
  }
}

export function reviewToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const reviewer = store.db.principal.find((principal) => principal.id === row.reviewer_id)
  return {
    id: row.id,
    taskId: row.task_id,
    artifactId: row.artifact_id ?? null,
    artifactVersion: row.artifact_version ?? null,
    runId: row.run_id ?? null,
    criteria: row.criteria ?? '',
    reviewerId: row.reviewer_id ?? null,
    reviewerName: reviewer?.name ?? row.reviewer_id ?? null,
    status: row.status,
    decision: row.decision ?? null,
    reviewNote: row.review_note ?? '',
    decidedBy: row.decided_by ?? null,
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    decidedAt: row.decided_at ?? null,
    version: Number(row.version ?? 1),
  }
}

export function agentProfileToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const activeRunCount = store.db.run.filter(
    (run) =>
      run.agent_profile_id === row.id &&
      ['queued', 'running', 'waiting_input', 'waiting_approval', 'paused'].includes(String(run.status)),
  ).length
  const lastHeartbeat = row.last_heartbeat_at ? Date.parse(String(row.last_heartbeat_at)) : Number.NaN
  const online = Number.isFinite(lastHeartbeat) && Date.parse('2027-01-02T01:00:00.000Z') - lastHeartbeat < 120_000
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    principalId: row.principal_id,
    displayName: row.display_name,
    name: row.display_name,
    adapter: row.adapter,
    skills: parseJsonArray<string>(row.skills_json),
    controlCaps: parseJsonObject(row.control_caps_json),
    claimMode: row.claim_mode,
    maxAttempts: Number(row.max_attempts ?? 3),
    enabled: row.enabled === 1 || row.enabled === true,
    configRef: row.config_ref ?? null,
    lastHeartbeatAt: row.last_heartbeat_at ?? null,
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    online,
    activeRunCount,
  }
}

export function runToApi(store: PrototypeStore, row: Row): Record<string, unknown> {
  const profile = store.db.agent_profile.find((entry) => entry.id === row.agent_profile_id)
  const bot = store.db.principal.find((entry) => entry.id === row.bot_principal_id)
  const task = store.db.task.find((entry) => entry.id === row.task_id)
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    taskId: row.task_id,
    taskTitle: task?.title ?? row.task_id,
    agentProfileId: row.agent_profile_id,
    botPrincipalId: row.bot_principal_id,
    botName: bot?.name ?? profile?.display_name ?? row.bot_principal_id,
    status: row.status,
    attempt: Number(row.attempt ?? 1),
    maxAttempts: Number(row.max_attempts ?? 3),
    leaseExpiresAt: row.lease_expires_at ?? null,
    hasLease: Boolean(row.lease_token),
    leaseValid: Boolean(
      row.lease_token && row.lease_expires_at && String(row.lease_expires_at) > '2027-01-02T01:00:00.000Z',
    ),
    progress: row.progress ?? null,
    step: row.step ?? null,
    lastHeartbeatAt: row.last_heartbeat_at ?? null,
    startedAt: row.started_at ?? null,
    endedAt: row.ended_at ?? null,
    lastMessage: row.last_message ?? '',
    triggeredBy: row.triggered_by ?? null,
    version: Number(row.version ?? 1),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export function runEventToApi(row: Row): Record<string, unknown> {
  return {
    id: row.id,
    runId: row.run_id,
    attempt: Number(row.attempt ?? 1),
    eventId: row.event_id,
    type: row.type,
    level: row.level ?? 'info',
    message: row.message ?? '',
    payload: parseJsonObject(row.payload_json),
    isStale: row.is_stale === 1 || row.is_stale === true,
    createdAt: row.created_at,
  }
}
