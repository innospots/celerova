export * from './shared/index.js'
export * from './appearance/index.js'
export * from './capability/index.js'
export * from './workspace/index.js'
export * from './project/index.js'
export * from './member/index.js'
export * from './task/index.js'
export * from './field/index.js'
export * from './label/index.js'
export * from './milestone/index.js'
export * from './saved-query/index.js'
export * from './navigation/index.js'
export * from './notification/index.js'
export * from './collaboration/index.js'
export * from './review/index.js'
export * from './agent/index.js'
export * from './run/index.js'
export * from './status-scheme/index.js'
export * from './field-access/index.js'

import { APPEARANCE_CONTRACTS } from './appearance/index.js'
import { CAPABILITY_CONTRACTS } from './capability/index.js'
import { WORKSPACE_CONTRACTS } from './workspace/index.js'
import { PROJECT_CONTRACTS } from './project/index.js'
import { MEMBER_CONTRACTS } from './member/index.js'
import { TASK_CONTRACTS } from './task/index.js'
import { FIELD_CONTRACTS } from './field/index.js'
import { LABEL_CONTRACTS } from './label/index.js'
import { MILESTONE_CONTRACTS } from './milestone/index.js'
import { SAVED_QUERY_CONTRACTS } from './saved-query/index.js'
import { NAVIGATION_CONTRACTS } from './navigation/index.js'
import { NOTIFICATION_CONTRACTS } from './notification/index.js'
import { COLLABORATION_CONTRACTS } from './collaboration/index.js'
import { REVIEW_CONTRACTS } from './review/index.js'
import { AGENT_CONTRACTS } from './agent/index.js'
import { RUN_CONTRACTS } from './run/index.js'
import { STATUS_SCHEME_CONTRACTS } from './status-scheme/index.js'
import { FIELD_ACCESS_CONTRACTS } from './field-access/index.js'

export const ALL_CONTRACTS = [
  ...APPEARANCE_CONTRACTS,
  ...CAPABILITY_CONTRACTS,
  ...WORKSPACE_CONTRACTS,
  ...PROJECT_CONTRACTS,
  ...MEMBER_CONTRACTS,
  ...TASK_CONTRACTS,
  ...FIELD_CONTRACTS,
  ...LABEL_CONTRACTS,
  ...MILESTONE_CONTRACTS,
  ...SAVED_QUERY_CONTRACTS,
  ...NAVIGATION_CONTRACTS,
  ...NOTIFICATION_CONTRACTS,
  ...COLLABORATION_CONTRACTS,
  ...REVIEW_CONTRACTS,
  ...AGENT_CONTRACTS,
  ...RUN_CONTRACTS,
  ...STATUS_SCHEME_CONTRACTS,
  ...FIELD_ACCESS_CONTRACTS,
] as const
