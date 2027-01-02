export type FieldDefValueType =
  | 'text'
  | 'markdown'
  | 'enum'
  | 'number'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'user'
  | 'url'

export interface FieldDefOption {
  value: string
  label: string
  colorToken?: string
  active?: boolean
}

export interface FieldDefinitionView {
  fieldId: string
  label: string
  valueType: FieldDefValueType
  cardinality?: 'single' | 'multiple'
  options?: FieldDefOption[]
  unit?: string
  precision?: number
  required?: boolean
  emptyLabel?: string
  capabilities?: {
    filter?: boolean
    sort?: boolean
    group?: boolean
    aggregate?: boolean
  }
}

export type FilterAstNode =
  | { kind: 'group'; op: 'and' | 'or'; children: FilterAstNode[] }
  | { kind: 'cond'; fieldId: string; op: string; value?: unknown }

export interface QuerySortItem {
  fieldId: string
  direction: 'asc' | 'desc'
}

export interface QuerySpec {
  filter?: FilterAstNode
  sort?: QuerySortItem[]
  limit?: number
  offset?: number
  search?: string
  groupBy?: string[]
  groupKey?: string
  expandedGroups?: string[]
}

export const TASK_DETAIL_SLOTS = [
  'task-detail.sidebar',
  'task-detail.tabs',
  'task-detail.actions',
  'workspace.assistant',
  'project.detail',
  'detail.main.afterDescription',
  'detail.main.beforeArtifacts',
  'detail.sidebar.afterProperties',
  'detail.tabs',
  'detail.actions',
  'detail.right',
  'dialog.registry',
] as const

export type TaskDetailSlot = (typeof TASK_DETAIL_SLOTS)[number]

export interface SlotContributionInput {
  componentId: string
  when?: string
  order?: number
  binding?: Record<string, unknown>
  readOnly?: boolean
}

export function contributionsForSlot(
  slot: string,
  list: readonly SlotContributionInput[],
): SlotContributionInput[] | null {
  if (!(TASK_DETAIL_SLOTS as readonly string[]).includes(slot)) return null
  return list.map((item) => ({ ...item }))
}

export type TaskPriority = 'urgent' | 'high' | 'normal' | 'low'

export interface TaskViewModel {
  id: string
  title: string
  statusId: string
  statusCategory: string
  priority: TaskPriority
  version: number
  assigneeId?: string
  labelIds?: string[]
  startDate: string
  endDate: string
  dueDate?: string
  group?: string
  teamId?: string
  progress?: number
  custom?: Record<string, unknown>
}

export interface ProgressSummary {
  total: number
  completed: number
  completionRate: number | null
  segments: Record<string, number>
}
