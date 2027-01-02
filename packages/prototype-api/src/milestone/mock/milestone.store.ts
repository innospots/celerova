import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import type { Row } from '../../shared/prototype-state.js'
import {
  appendActivity,
  asRecord,
  booleanValue,
  optionalString,
  requiredText,
  rowId,
} from '../../shared/domain.js'
import {
  assertExpectedVersion,
  conflict,
  invalid,
  notFound,
  reject,
} from '../../shared/errors.js'
import { milestoneSummary, milestoneToApi, taskToApi } from '../../shared/serializers.js'

const MILESTONE_LIFECYCLES = [
  'not_started',
  'active',
  'pending_acceptance',
  'achieved',
  'canceled',
] as const

type MilestoneLifecycle = (typeof MILESTONE_LIFECYCLES)[number]

const LIFECYCLE_TRANSITIONS: Record<MilestoneLifecycle, readonly MilestoneLifecycle[]> = {
  not_started: ['active', 'canceled'],
  active: ['pending_acceptance', 'achieved', 'canceled'],
  pending_acceptance: ['active', 'achieved', 'canceled'],
  achieved: ['active'],
  canceled: ['active'],
}

function dayValue(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    invalid('targetDate', '目标日期格式必须为 YYYY-MM-DD')
  }
  const parsed = new Date(`${value}T00:00:00.000Z`)
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    invalid('targetDate', '目标日期不合法')
  }
  return value
}

function versionOf(row: Row): number {
  return Number(row.version ?? 1)
}

function requireVersion(row: Row, body: Record<string, unknown>): void {
  if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
    reject('expectedVersion', 'expected_version_required', '缺少数据版本号，请刷新后重试')
  }
  if (Number(body.expectedVersion) !== versionOf(row)) {
    conflict('expectedVersion 与当前版本不一致')
  }
  assertExpectedVersion(row, body)
}

function requireMilestoneRow(store: PrototypeStore, milestoneId: string): Row {
  const row = findById(store.db.milestone, milestoneId)
  if (!row) notFound('里程碑不存在')
  return row
}

function assertArchived(row: Row): void {
  if (row.archived_at !== null && row.archived_at !== undefined) {
    reject('milestone', 'milestone_archived', '里程碑已归档，无法执行该操作')
  }
}

function assertMembershipMutable(row: Row): void {
  assertArchived(row)
  if (row.lifecycle === 'achieved') {
    reject('milestone', 'milestone_achieved_locked', '里程碑已达成并锁定，如需调整请先重开')
  }
}

function touch(row: Row, timestamp: string): void {
  row.version = versionOf(row) + 1
  row.updated_at = timestamp
}

function linkToApi(link: Row): Record<string, unknown> {
  return {
    milestoneId: link.milestone_id,
    taskId: link.task_id,
    relationRole: link.relation_role,
    primary: link.relation_role === 'primary',
    required: booleanValue(link.required, false),
    exempted: booleanValue(link.exempted, false),
    exemptReason: link.exempt_reason ?? '',
    createdAt: link.created_at,
    updatedAt: link.updated_at,
  }
}

function milestoneLinks(store: PrototypeStore, milestoneId: string): Row[] {
  return store.db.milestone_task.filter((entry) => entry.milestone_id === milestoneId)
}

function taskLinkRows(store: PrototypeStore, milestoneId: string): Array<Record<string, unknown>> {
  const rows: Array<Record<string, unknown>> = []
  for (const link of milestoneLinks(store, milestoneId)) {
    const task = findById(store.db.task, link.task_id)
    if (!task || task.archived_at !== null) continue
    rows.push({
      ...taskToApi(store, task),
      milestoneLink: linkToApi(link),
    })
  }
  return rows
}

function buildSnapshot(
  store: PrototypeStore,
  row: Row,
  summary: Record<string, unknown>,
  actorId: string,
  timestamp: string,
): Record<string, unknown> {
  const taskVersions: Record<string, number> = {}
  const taskIds: string[] = []
  for (const link of milestoneLinks(store, String(row.id))) {
    const task = findById(store.db.task, link.task_id)
    if (!task || task.archived_at !== null) continue
    const taskId = String(task.id)
    if (taskId in taskVersions) continue
    taskIds.push(taskId)
    taskVersions[taskId] = versionOf(task)
  }
  return {
    acceptanceVersion: Number(row.acceptance_version ?? 1),
    achievedAt: timestamp,
    achievedBy: actorId,
    taskIds,
    taskVersions,
    summary,
    acceptanceCriteria: String(row.acceptance_criteria ?? ''),
  }
}

function autoAchieveIfEligible(
  store: PrototypeStore,
  row: Row,
  actorId: string,
  timestamp: string,
): Row {
  if (
    row.acceptance_mode !== 'auto' ||
    (row.lifecycle !== 'active' && row.lifecycle !== 'pending_acceptance')
  ) {
    return row
  }
  const summary = milestoneSummary(store, String(row.id))
  if (
    Number(summary.effectiveTotal ?? 0) === 0 ||
    Number(summary.remainingRequiredCount ?? 0) > 0
  ) {
    return row
  }
  row.lifecycle = 'achieved'
  row.acceptance_snapshot_json = JSON.stringify(
    buildSnapshot(store, row, summary, actorId, timestamp),
  )
  touch(row, timestamp)
  return row
}

function createQuickTask(
  store: PrototypeStore,
  actorId: string,
  projectId: string,
  title: string,
): Row {
  const scheme = store.config.statusScheme
  const status =
    scheme.statuses.find((entry) => entry.id === scheme.defaultStatus && entry.enabled !== false) ??
    scheme.statuses.find((entry) => entry.enabled !== false)
  if (!status) reject('statusId', 'task_status_unavailable', '任务状态方案不可用')
  const timestamp = store.now()
  const row: Row = {
    id: rowId('task', store),
    title,
    status_id: status.id,
    status_category: status.category,
    priority: 'normal',
    estimate: null,
    assignee_id: null,
    due_day: null,
    version: 1,
    data_json: '{}',
    updated_at: timestamp,
    workspace_id: store.workspaceId(),
    project_id: projectId,
    type_id: 'Task',
    code: `T-${store.db.task.length + 1}`,
    description: '',
    created_by: actorId,
    owner_id: actorId,
    start_day: null,
    completed_at: null,
    created_at: timestamp,
    archived_at: null,
    parent_id: null,
  }
  store.db.task.push(row)
  appendActivity(store, String(row.id), 'task.created', actorId, {
    after: {
      title,
      typeId: 'Task',
      statusId: status.id,
      priority: 'normal',
      ownerId: actorId,
      executorId: null,
      dueDate: null,
    },
  })
  return row
}

function normalizedLifecycle(value: unknown): MilestoneLifecycle {
  if (
    typeof value !== 'string' ||
    !(MILESTONE_LIFECYCLES as readonly string[]).includes(value)
  ) {
    reject('lifecycle', 'invalid_milestone_lifecycle', '里程碑状态值不合法')
  }
  return value as MilestoneLifecycle
}

function addLink(
  store: PrototypeStore,
  milestone: Row,
  task: Row,
  primary: boolean,
  required: boolean,
  exempted: boolean,
  exemptReason: string,
  timestamp: string,
): Row {
  const taskId = String(task.id)
  if (primary) {
    for (const entry of store.db.milestone_task) {
      if (entry.task_id === taskId && entry.relation_role === 'primary') {
        entry.relation_role = 'member'
        entry.updated_at = timestamp
      }
    }
  }
  const link: Row = {
    milestone_id: String(milestone.id),
    task_id: taskId,
    relation_role: primary ? 'primary' : 'member',
    required: required ? 1 : 0,
    exempted: exempted ? 1 : 0,
    exempt_reason: exempted ? exemptReason : '',
    created_at: timestamp,
    updated_at: timestamp,
  }
  store.db.milestone_task.push(link)
  return link
}

export function refreshAutoMilestonesAfterTaskChange(
  store: PrototypeStore,
  taskId: string,
  actorId: string,
): void {
  const milestoneIds = [
    ...new Set(
      store.db.milestone_task
        .filter((entry) => entry.task_id === taskId)
        .map((entry) => String(entry.milestone_id)),
    ),
  ]
  const timestamp = store.now()
  for (const milestoneId of milestoneIds) {
    const milestone = findById(store.db.milestone, milestoneId)
    if (
      !milestone ||
      milestone.archived_at !== null ||
      milestone.acceptance_mode !== 'auto' ||
      (milestone.lifecycle !== 'active' && milestone.lifecycle !== 'pending_acceptance')
    ) {
      continue
    }
    autoAchieveIfEligible(store, milestone, actorId, timestamp)
  }
}

export class MilestoneStore {
  constructor(private readonly store: PrototypeStore) {}

  list(query: Record<string, unknown>): Record<string, unknown> {
    const includeArchived =
      query.includeArchived === true ||
      query.includeArchived === 'true' ||
      query.archived === 'true'
    const projectId = optionalString(query.projectId)
    const lifecycle = optionalString(query.lifecycle)
    const search = optionalString(query.search)?.toLowerCase()
    const milestones = this.store.db.milestone
      .filter((row) => {
        if (!includeArchived && row.archived_at !== null) return false
        if (projectId && row.project_id !== projectId) return false
        if (lifecycle && row.lifecycle !== lifecycle) return false
        if (
          search &&
          !`${String(row.title)} ${String(row.goal ?? '')}`.toLowerCase().includes(search)
        ) {
          return false
        }
        return true
      })
      .sort((left, right) =>
        String(left.target_day ?? '').localeCompare(String(right.target_day ?? '')),
      )
      .map((row) => milestoneToApi(this.store, row))
    const totals = milestones.reduce<{
      total: number
      completed: number
      overdue: number
      unscheduled: number
    }>(
      (accumulator, item) => {
        const summary = asRecord(item.summary)
        accumulator.total += 1
        accumulator.completed += Number(summary.completedCount ?? 0)
        accumulator.overdue += Number(summary.overdueCount ?? 0)
        accumulator.unscheduled += Number(summary.unscheduledCount ?? 0)
        return accumulator
      },
      { total: 0, completed: 0, overdue: 0, unscheduled: 0 },
    )
    return { milestones, totals }
  }

  get(milestoneId: string): Record<string, unknown> {
    const row = requireMilestoneRow(this.store, milestoneId)
    const rows = taskLinkRows(this.store, String(row.id))
    return {
      milestone: milestoneToApi(this.store, row),
      tasks: rows,
      rows,
      links: milestoneLinks(this.store, String(row.id)).map(linkToApi),
      summary: milestoneSummary(this.store, String(row.id)),
    }
  }

  create(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    if (typeof body.title !== 'string' || !body.title.trim()) {
      reject('title', 'milestone_title_required', '里程碑名称不能为空')
    }
    const title = requiredText(body.title, 'title')
    const projectId = requiredText(body.projectId, 'projectId')
    const project = findById(this.store.db.project, projectId)
    if (!project || project.status !== 'active' || project.workspace_id !== this.store.workspaceId()) {
      reject('projectId', 'invalid_project_id', '所属项目不存在或不可用')
    }
    const ownerId = optionalString(body.ownerId) ?? actorId
    if (!findById(this.store.db.principal, ownerId)) {
      reject('ownerId', 'invalid_milestone_owner', '所选负责人不属于当前工作空间')
    }
    const acceptanceMode = optionalString(body.acceptanceMode) ?? 'manual'
    if (acceptanceMode !== 'manual' && acceptanceMode !== 'auto') {
      reject('acceptanceMode', 'invalid_acceptance_mode', '验收方式不正确')
    }
    const targetDay = dayValue(body.targetDate ?? body.targetDay)
    const timestamp = this.store.now()
    const row: Row = {
      id: rowId('ms', this.store),
      workspace_id: this.store.workspaceId(),
      project_id: projectId,
      title,
      goal: optionalString(body.goal) ?? '',
      owner_id: ownerId,
      target_day: targetDay,
      lifecycle: 'not_started',
      acceptance_criteria: optionalString(body.acceptanceCriteria) ?? '',
      acceptance_mode: acceptanceMode,
      membership_mode: optionalString(body.membershipMode) ?? 'explicit',
      acceptance_version: 1,
      acceptance_snapshot_json: null,
      version: 1,
      created_by: actorId,
      created_at: timestamp,
      updated_at: timestamp,
      archived_at: null,
    }
    this.store.db.milestone.push(row)
    return { milestone: milestoneToApi(this.store, row) }
  }

  update(
    actorId: string,
    milestoneId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    const row = requireMilestoneRow(this.store, milestoneId)
    requireVersion(row, body)
    assertArchived(row)

    const nextTitle =
      'title' in body
        ? typeof body.title === 'string' && body.title.trim()
          ? body.title.trim()
          : reject('title', 'milestone_title_required', '里程碑名称不能为空')
        : String(row.title)
    const nextGoal =
      'goal' in body ? (optionalString(body.goal) ?? '') : String(row.goal ?? '')
    const nextTargetDay =
      'targetDate' in body || 'targetDay' in body
        ? dayValue(body.targetDate ?? body.targetDay)
        : (row.target_day ?? null)
    const nextCriteria =
      'acceptanceCriteria' in body
        ? (optionalString(body.acceptanceCriteria) ?? '')
        : String(row.acceptance_criteria ?? '')
    const nextAcceptanceMode =
      'acceptanceMode' in body
        ? (optionalString(body.acceptanceMode) ?? '')
        : String(row.acceptance_mode ?? 'manual')
    if (nextAcceptanceMode !== 'manual' && nextAcceptanceMode !== 'auto') {
      reject('acceptanceMode', 'invalid_acceptance_mode', '验收方式不正确')
    }
    let nextOwnerId = row.owner_id ?? null
    if ('ownerId' in body) {
      const ownerId = optionalString(body.ownerId)
      if (!ownerId) {
        reject('ownerId', 'invalid_milestone_owner', '所选负责人不属于当前工作空间')
      }
      if (!findById(this.store.db.principal, ownerId)) {
        reject('ownerId', 'invalid_milestone_owner', '所选负责人不属于当前工作空间')
      }
      nextOwnerId = ownerId
    }

    const currentLifecycle = normalizedLifecycle(row.lifecycle)
    const nextLifecycle =
      'lifecycle' in body ? normalizedLifecycle(body.lifecycle) : currentLifecycle
    if (nextLifecycle !== currentLifecycle) {
      const allowed = LIFECYCLE_TRANSITIONS[currentLifecycle] ?? []
      if (!allowed.includes(nextLifecycle)) {
        reject(
          'lifecycle',
          `invalid_milestone_transition:${currentLifecycle}->${nextLifecycle}`,
          '当前状态不支持该流转',
        )
      }
      if (nextLifecycle === 'achieved') {
        const summary = milestoneSummary(this.store, String(row.id))
        if (Number(summary.remainingRequiredCount ?? 0) > 0) {
          reject(
            'lifecycle',
            'milestone_required_tasks_unfinished',
            '还有必做任务未完成，完成或豁免后才能确认达成',
          )
        }
      }
    }

    const timestamp = this.store.now()
    const wasAchieved = currentLifecycle === 'achieved'
    const becomesAchieved = nextLifecycle === 'achieved' && !wasAchieved
    const reopens = wasAchieved && nextLifecycle !== 'achieved'

    row.title = nextTitle
    row.goal = nextGoal
    row.target_day = nextTargetDay
    row.owner_id = nextOwnerId
    row.acceptance_criteria = nextCriteria
    row.acceptance_mode = nextAcceptanceMode
    row.lifecycle = nextLifecycle

    if (becomesAchieved) {
      const summary = milestoneSummary(this.store, String(row.id))
      row.acceptance_snapshot_json = JSON.stringify(
        buildSnapshot(this.store, row, summary, actorId, timestamp),
      )
    } else if (reopens) {
      row.acceptance_version = Number(row.acceptance_version ?? 1) + 1
      row.acceptance_snapshot_json = null
    }
    touch(row, timestamp)
    return { milestone: milestoneToApi(this.store, row) }
  }

  archive(milestoneId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = requireMilestoneRow(this.store, milestoneId)
    requireVersion(row, body)
    if (row.archived_at !== null && row.archived_at !== undefined) {
      return { milestone: milestoneToApi(this.store, row) }
    }
    const timestamp = this.store.now()
    row.archived_at = timestamp
    touch(row, timestamp)
    return { milestone: milestoneToApi(this.store, row) }
  }

  listTasks(milestoneId: string, query: Record<string, unknown>): Record<string, unknown> {
    const row = requireMilestoneRow(this.store, milestoneId)
    const allRows = taskLinkRows(this.store, String(row.id))
    const category = optionalString(query.category)
    const rows = category
      ? allRows.filter((task) => task.statusCategory === category)
      : allRows
    return {
      rows,
      items: rows,
      tasks: rows,
      rowCount: rows.length,
      links: milestoneLinks(this.store, String(row.id)).map(linkToApi),
      summary: milestoneSummary(this.store, String(row.id)),
      milestone: milestoneToApi(this.store, row),
    }
  }

  addTask(
    actorId: string,
    milestoneId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    const milestone = requireMilestoneRow(this.store, milestoneId)
    requireVersion(milestone, body)
    assertMembershipMutable(milestone)

    const taskIds: string[] = []
    if (body.taskIds !== undefined) {
      if (
        !Array.isArray(body.taskIds) ||
        !body.taskIds.every((item) => typeof item === 'string' && item.trim())
      ) {
        reject('taskIds', 'invalid_task_ids', '任务选择无效，请重新勾选')
      }
      taskIds.push(...body.taskIds.map((item) => String(item).trim()))
    }
    if (body.taskId !== undefined) {
      taskIds.push(requiredText(body.taskId, 'taskId'))
    }

    const newTaskTitles: string[] = []
    if (body.newTasks !== undefined) {
      if (!Array.isArray(body.newTasks)) {
        reject('newTasks', 'invalid_new_tasks', '快速创建的任务参数不正确')
      }
      for (const item of body.newTasks) {
        const entry = asRecord(item)
        if (typeof entry.title !== 'string' || !entry.title.trim()) {
          reject('newTasks', 'invalid_new_tasks', '快速创建的任务标题不能为空')
        }
        newTaskTitles.push(entry.title.trim())
      }
    }

    const uniqueIds = [...new Set(taskIds)]
    if (uniqueIds.length === 0 && newTaskTitles.length === 0) {
      reject('taskIds', 'invalid_task_ids', '请选择至少一个任务')
    }

    const existingTaskRows: Row[] = []
    for (const taskId of uniqueIds) {
      const task = findById(this.store.db.task, taskId)
      if (
        !task ||
        task.archived_at !== null ||
        task.project_id !== milestone.project_id ||
        task.workspace_id !== milestone.workspace_id
      ) {
        reject('taskId', `task_not_in_project:${taskId}`, '所选任务不属于当前项目')
      }
      const linked = this.store.db.milestone_task.some(
        (entry) => entry.milestone_id === milestoneId && entry.task_id === taskId,
      )
      if (linked) {
        reject('taskId', `task_already_linked:${taskId}`, '该任务已在里程碑中')
      }
      existingTaskRows.push(task)
    }

    const primary =
      booleanValue(body.primary, false) || body.relationRole === 'primary'
    const required = body.required === undefined ? true : booleanValue(body.required, true)
    const exempted = booleanValue(body.exempted, false)
    const exemptReason = optionalString(body.exemptReason) ?? ''
    if (exempted && !exemptReason) {
      reject('exemptReason', 'exempt_reason_required', '将任务设为豁免时，请填写豁免原因')
    }

    const timestamp = this.store.now()
    const createdTasks = newTaskTitles.map((title) =>
      createQuickTask(this.store, actorId, String(milestone.project_id), title),
    )
    const linkedTasks = [...existingTaskRows, ...createdTasks]
    let lastLink: Row | undefined
    for (const task of linkedTasks) {
      lastLink = addLink(
        this.store,
        milestone,
        task,
        primary,
        required,
        exempted,
        exemptReason,
        timestamp,
      )
    }

    if (milestone.lifecycle === 'not_started' && linkedTasks.length > 0) {
      milestone.lifecycle = 'active'
    }
    touch(milestone, timestamp)
    const saved = autoAchieveIfEligible(this.store, milestone, actorId, timestamp)
    return {
      milestone: milestoneToApi(this.store, saved),
      link: lastLink ? linkToApi(lastLink) : undefined,
      linkedTaskIds: linkedTasks.map((task) => String(task.id)),
    }
  }

  updateTask(
    actorId: string,
    milestoneId: string,
    taskId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    const milestone = requireMilestoneRow(this.store, milestoneId)
    requireVersion(milestone, body)
    assertMembershipMutable(milestone)
    const link = this.store.db.milestone_task.find(
      (entry) => entry.milestone_id === milestoneId && entry.task_id === taskId,
    )
    if (!link) {
      reject('taskId', 'task_not_linked_to_milestone', '该任务未关联到当前里程碑')
    }

    const nextRequired =
      'required' in body ? booleanValue(body.required, false) : booleanValue(link.required, false)
    const nextExempted =
      'exempted' in body ? booleanValue(body.exempted, false) : booleanValue(link.exempted, false)
    const nextExemptReason =
      'exemptReason' in body
        ? (optionalString(body.exemptReason) ?? '')
        : String(link.exempt_reason ?? '')
    if (nextExempted && !nextExemptReason) {
      reject('exemptReason', 'exempt_reason_required', '将任务设为豁免时，请填写豁免原因')
    }

    const timestamp = this.store.now()
    if (body.primary === true || body.relationRole === 'primary') {
      for (const entry of this.store.db.milestone_task) {
        if (entry.task_id === taskId && entry.relation_role === 'primary') {
          entry.relation_role = 'member'
          entry.updated_at = timestamp
        }
      }
      link.relation_role = 'primary'
    } else if (body.primary === false || body.relationRole === 'member') {
      link.relation_role = 'member'
    }
    link.required = nextRequired ? 1 : 0
    link.exempted = nextExempted ? 1 : 0
    link.exempt_reason = nextExempted
      ? nextExemptReason
      : 'exempted' in body && body.exempted === false
        ? ''
        : nextExemptReason
    link.updated_at = timestamp
    touch(milestone, timestamp)
    const saved = autoAchieveIfEligible(this.store, milestone, actorId, timestamp)
    return {
      milestone: milestoneToApi(this.store, saved),
      link: linkToApi(link),
    }
  }

  removeTask(
    actorId: string,
    milestoneId: string,
    taskId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    const milestone = requireMilestoneRow(this.store, milestoneId)
    requireVersion(milestone, body)
    assertMembershipMutable(milestone)
    const before = this.store.db.milestone_task.length
    this.store.db.milestone_task = this.store.db.milestone_task.filter(
      (entry) => !(entry.milestone_id === milestoneId && entry.task_id === taskId),
    )
    if (before === this.store.db.milestone_task.length) {
      reject('taskId', 'task_not_linked_to_milestone', '该任务未关联到当前里程碑')
    }
    const timestamp = this.store.now()
    touch(milestone, timestamp)
    const saved = autoAchieveIfEligible(this.store, milestone, actorId, timestamp)
    return {
      milestone: milestoneToApi(this.store, saved),
      links: milestoneLinks(this.store, milestoneId).map(linkToApi),
    }
  }
}
