import { createAgentFixture } from '../agent/mock/agent.fixture.js'
import { createCollaborationFixture } from '../collaboration/mock/collaboration.fixture.js'
import { createFieldFixture } from '../field/mock/field.fixture.js'
import { createLabelFixture } from '../label/mock/label.fixture.js'
import { createMemberFixture } from '../member/mock/member.fixture.js'
import { createMilestoneFixture } from '../milestone/mock/milestone.fixture.js'
import { createNavigationFixture } from '../navigation/mock/navigation.fixture.js'
import { createNotificationFixture } from '../notification/mock/notification.fixture.js'
import { createProjectFixture } from '../project/mock/project.fixture.js'
import { createReviewFixture } from '../review/mock/review.fixture.js'
import { createRunFixture } from '../run/mock/run.fixture.js'
import { createSavedQueryFixture } from '../saved-query/mock/saved-query.fixture.js'
import { createTaskFixture } from '../task/mock/task.fixture.js'
import { createWorkspaceFixture } from '../workspace/mock/workspace.fixture.js'

export type Row = Record<string, any>

export interface AppearanceSettings {
  theme: string
  colorMode: 'light' | 'dark' | 'system'
  density: 'comfortable' | 'compact'
  sidebarCollapsed: boolean
  accent: string
  radius: number
}

export interface StatusScheme {
  id: string
  version: number
  name: string
  defaultStatus: string
  statuses: Array<{
    id: string
    name: string
    category: string
    colorToken: string
    enabled: boolean
    initial?: boolean
    terminal?: boolean
  }>
  transitions: Array<{
    from: string
    to: string
    enabled: boolean
    requiredFields: string[]
    guard?: Record<string, unknown>
    confirmMessage?: string
    requiredCondition?: Record<string, unknown>
  }>
  disabledMap?: Record<string, string>
}

export interface FieldAccessRule {
  fieldId: string
  role: 'admin' | 'member' | 'viewer'
  access: 'hidden' | 'read' | 'write'
}

export interface PrototypeConfig {
  appearance: AppearanceSettings
  navigation?: Record<string, unknown>
  capabilities: Record<string, unknown>
  statusScheme: StatusScheme
  fieldAccess: FieldAccessRule[]
  fieldAccessVersion?: number
  notificationPreferences: Row[]
  agentTokens: Row[]
}

export interface PrototypeDatabase {
  activity: Row[]
  agent_profile: Row[]
  artifact: Row[]
  comment: Row[]
  comment_mention: Row[]
  comment_revision: Row[]
  field_def: Row[]
  field_option: Row[]
  label: Row[]
  membership: Row[]
  milestone: Row[]
  milestone_task: Row[]
  navigation_entry: Row[]
  notification: Row[]
  notification_preference: Row[]
  principal: Row[]
  project: Row[]
  project_member: Row[]
  relation: Row[]
  review: Row[]
  run: Row[]
  run_event: Row[]
  saved_query: Row[]
  task: Row[]
  task_label: Row[]
  task_participant: Row[]
  type_field: Row[]
  workspace: Row[]
}

const EMPTY_PROJECT_ID = 'proj-empty'
const FIXED_CLOCK = '2027-01-02T01:00:00.000Z'

function createFixtureDatabase(): PrototypeDatabase {
  return {
    ...createAgentFixture(),
    ...createCollaborationFixture(),
    ...createFieldFixture(),
    ...createLabelFixture(),
    ...createMemberFixture(),
    ...createMilestoneFixture(),
    ...createNavigationFixture(),
    ...createNotificationFixture(),
    ...createProjectFixture(),
    ...createReviewFixture(),
    ...createRunFixture(),
    ...createSavedQueryFixture(),
    ...createTaskFixture(),
    ...createWorkspaceFixture(),
  }
}

function initialStatusScheme(): StatusScheme {
  return {
    id: 'default',
    version: 1,
    name: '默认任务状态方案',
    defaultStatus: 'todo',
    statuses: [
      { id: 'todo', name: '待处理', category: 'todo', colorToken: 'gray', enabled: true, initial: true },
      { id: 'active', name: '进行中', category: 'active', colorToken: 'blue', enabled: true },
      { id: 'review', name: '待审核', category: 'review', colorToken: 'purple', enabled: true },
      { id: 'blocked', name: '阻塞', category: 'blocked', colorToken: 'red', enabled: true },
      { id: 'done', name: '已完成', category: 'done', colorToken: 'green', enabled: true, terminal: true },
      { id: 'canceled', name: '已取消', category: 'canceled', colorToken: 'gray', enabled: true, terminal: true },
    ],
    transitions: [
      { from: 'todo', to: 'active', enabled: true, requiredFields: [] },
      { from: 'todo', to: 'blocked', enabled: true, requiredFields: [] },
      { from: 'active', to: 'review', enabled: true, requiredFields: [] },
      { from: 'active', to: 'blocked', enabled: true, requiredFields: [] },
      { from: 'active', to: 'done', enabled: true, requiredFields: [] },
      { from: 'review', to: 'active', enabled: true, requiredFields: [] },
      { from: 'review', to: 'done', enabled: true, requiredFields: [] },
      { from: 'blocked', to: 'active', enabled: true, requiredFields: [] },
      { from: 'done', to: 'active', enabled: true, requiredFields: [] },
      { from: 'todo', to: 'canceled', enabled: true, requiredFields: [] },
      { from: 'active', to: 'canceled', enabled: true, requiredFields: [] },
    ],
  }
}

function initialFieldAccess(): FieldAccessRule[] {
  const rules: FieldAccessRule[] = []
  const defaults: Record<string, Record<FieldAccessRule['role'], FieldAccessRule['access']>> = {
    customerTier: { admin: 'write', member: 'read', viewer: 'read' },
    sprint: { admin: 'write', member: 'write', viewer: 'read' },
    businessValue: { admin: 'write', member: 'read', viewer: 'hidden' },
    externalDocUrl: { admin: 'write', member: 'read', viewer: 'read' },
  }
  for (const [fieldId, roles] of Object.entries(defaults)) {
    rules.push(
      { fieldId, role: 'admin', access: roles.admin },
      { fieldId, role: 'member', access: roles.member },
      { fieldId, role: 'viewer', access: roles.viewer },
    )
  }
  return rules
}

export function createPrototypeState(): {
  db: PrototypeDatabase
  config: PrototypeConfig
  fixedClock: string
} {
  const db = createFixtureDatabase()
  if (!db.project.some((project) => project.id === EMPTY_PROJECT_ID)) {
    db.project.push({
      id: EMPTY_PROJECT_ID,
      workspace_id: 'ws-default',
      name: '空项目示例',
      owner_id: 'u-demo-1',
      visibility: 'team',
      product_line: null,
      status: 'active',
      version: 1,
      created_at: FIXED_CLOCK,
      updated_at: FIXED_CLOCK,
    })
    db.project_member.push(
      { project_id: EMPTY_PROJECT_ID, principal_id: 'u-demo-1', role: 'owner', created_at: FIXED_CLOCK },
      { project_id: EMPTY_PROJECT_ID, principal_id: 'u-1', role: 'editor', created_at: FIXED_CLOCK },
    )
  }

  const capabilities = {
    workspace: true,
    project: true,
    agent: true,
    automation: true,
    review: true,
    extensions: true,
    list: [
      { id: 'workspace', name: '工作空间', enabled: true },
      { id: 'project', name: '项目与五视图', enabled: true },
      { id: 'collaboration', name: '协作与评论', enabled: true },
      { id: 'review', name: '交付物与审核', enabled: true },
      { id: 'agent', name: 'Agent 运行与调度', enabled: true },
      { id: 'extensions', name: '插件扩展', enabled: true },
    ],
  }

  const config: PrototypeConfig = {
    appearance: {
      theme: 'qing-hui',
      colorMode: 'light',
      density: 'comfortable',
      sidebarCollapsed: false,
      accent: 'violet',
      radius: 12,
    },
    navigation: {
      mode: 'expanded',
      showProjectShortcuts: true,
      showUnreadBadge: true,
    },
    capabilities,
    statusScheme: initialStatusScheme(),
    fieldAccess: initialFieldAccess(),
    fieldAccessVersion: 1,
    notificationPreferences: [],
    agentTokens: [],
  }

  return { db, config, fixedClock: FIXED_CLOCK }
}

export function parseJsonField<T = Record<string, unknown>>(value: unknown, fallback: T): T {
  if (value === null || value === undefined || value === '') return fallback
  if (typeof value === 'object') return value as T
  if (typeof value !== 'string') return fallback
  try {
    return JSON.parse(value) as T
  } catch {
    return fallback
  }
}

export function parseJsonArray<T = unknown>(value: unknown): T[] {
  const parsed = parseJsonField<unknown>(value, [])
  return Array.isArray(parsed) ? (parsed as T[]) : []
}

export function parseJsonObject(value: unknown): Record<string, unknown> {
  const parsed = parseJsonField<unknown>(value, {})
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : {}
}
