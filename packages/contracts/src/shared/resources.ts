export const RESOURCE_CODES = [
  'celerova.appearance:view',
  'celerova.appearance:update',
  'celerova.capability:view',
  'celerova.workspace:view',
  'celerova.workspace:plan',
  'celerova.project:view',
  'celerova.project:create',
  'celerova.project:update',
  'celerova.member:view',
  'celerova.task:view',
  'celerova.task:create',
  'celerova.task:update',
  'celerova.task:delete',
  'celerova.field:view',
  'celerova.field:update',
  'celerova.label:view',
  'celerova.label:update',
  'celerova.milestone:view',
  'celerova.milestone:update',
  'celerova.saved-query:view',
  'celerova.saved-query:update',
  'celerova.saved-query:execute',
  'celerova.navigation:view',
  'celerova.navigation:update',
  'celerova.notification:view',
  'celerova.notification:update',
  'celerova.collaboration:view',
  'celerova.collaboration:update',
  'celerova.review:view',
  'celerova.review:update',
  'celerova.agent:view',
  'celerova.agent:update',
  'celerova.run:view',
  'celerova.run:update',
  'celerova.run:control',
  'celerova.status-scheme:view',
  'celerova.status-scheme:update',
  'celerova.field-access:view',
  'celerova.field-access:update',
] as const

export type ResourceCode = (typeof RESOURCE_CODES)[number]

export const APPEARANCE_RESOURCES = { view: 'celerova.appearance:view', update: 'celerova.appearance:update' } as const
export const CAPABILITY_RESOURCES = { view: 'celerova.capability:view' } as const
export const WORKSPACE_RESOURCES = { view: 'celerova.workspace:view', plan: 'celerova.workspace:plan' } as const
export const PROJECT_RESOURCES = { view: 'celerova.project:view', create: 'celerova.project:create', update: 'celerova.project:update' } as const
export const MEMBER_RESOURCES = { view: 'celerova.member:view' } as const
export const TASK_RESOURCES = { view: 'celerova.task:view', create: 'celerova.task:create', update: 'celerova.task:update', delete: 'celerova.task:delete' } as const
export const FIELD_RESOURCES = { view: 'celerova.field:view', update: 'celerova.field:update' } as const
export const LABEL_RESOURCES = { view: 'celerova.label:view', update: 'celerova.label:update' } as const
export const MILESTONE_RESOURCES = { view: 'celerova.milestone:view', update: 'celerova.milestone:update' } as const
export const SAVED_QUERY_RESOURCES = {
  view: 'celerova.saved-query:view',
  update: 'celerova.saved-query:update',
  execute: 'celerova.saved-query:execute',
} as const
export const NAVIGATION_RESOURCES = { view: 'celerova.navigation:view', update: 'celerova.navigation:update' } as const
export const NOTIFICATION_RESOURCES = { view: 'celerova.notification:view', update: 'celerova.notification:update' } as const
export const COLLABORATION_RESOURCES = { view: 'celerova.collaboration:view', update: 'celerova.collaboration:update' } as const
export const REVIEW_RESOURCES = { view: 'celerova.review:view', update: 'celerova.review:update' } as const
export const AGENT_RESOURCES = { view: 'celerova.agent:view', update: 'celerova.agent:update' } as const
export const RUN_RESOURCES = { view: 'celerova.run:view', update: 'celerova.run:update', control: 'celerova.run:control' } as const
export const STATUS_SCHEME_RESOURCES = { view: 'celerova.status-scheme:view', update: 'celerova.status-scheme:update' } as const
export const FIELD_ACCESS_RESOURCES = { view: 'celerova.field-access:view', update: 'celerova.field-access:update' } as const
