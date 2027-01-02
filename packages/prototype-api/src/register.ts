import type { ApiRegistry } from '@comlino/service'
import { registerAgentEndpoints } from './agent/endpoint/register-agent-endpoints.js'
import { registerAppearanceEndpoints } from './appearance/endpoint/register-appearance-endpoints.js'
import { registerCapabilityEndpoints } from './capability/endpoint/register-capability-endpoints.js'
import { registerCollaborationEndpoints } from './collaboration/endpoint/register-collaboration-endpoints.js'
import { registerFieldAccessEndpoints } from './field-access/endpoint/register-field-access-endpoints.js'
import { registerFieldEndpoints } from './field/endpoint/register-field-endpoints.js'
import { registerLabelEndpoints } from './label/endpoint/register-label-endpoints.js'
import { registerMemberEndpoints } from './member/endpoint/register-member-endpoints.js'
import { registerMilestoneEndpoints } from './milestone/endpoint/register-milestone-endpoints.js'
import { registerNavigationEndpoints } from './navigation/endpoint/register-navigation-endpoints.js'
import { registerNotificationEndpoints } from './notification/endpoint/register-notification-endpoints.js'
import { registerProjectEndpoints } from './project/endpoint/register-project-endpoints.js'
import { registerReviewEndpoints } from './review/endpoint/register-review-endpoints.js'
import { registerRunEndpoints } from './run/endpoint/register-run-endpoints.js'
import { registerSavedQueryEndpoints } from './saved-query/endpoint/register-saved-query-endpoints.js'
import type { PrototypeStore } from './shared/prototype-store.js'
import { registerStatusSchemeEndpoints } from './status-scheme/endpoint/register-status-scheme-endpoints.js'
import { registerTaskEndpoints } from './task/endpoint/register-task-endpoints.js'
import { registerWorkspaceEndpoints } from './workspace/endpoint/register-workspace-endpoints.js'

export function registerPrototypeEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  registerAppearanceEndpoints(api, store)
  registerCapabilityEndpoints(api, store)
  registerWorkspaceEndpoints(api, store)
  registerProjectEndpoints(api, store)
  registerMemberEndpoints(api, store)
  registerTaskEndpoints(api, store)
  registerFieldEndpoints(api, store)
  registerLabelEndpoints(api, store)
  registerMilestoneEndpoints(api, store)
  registerSavedQueryEndpoints(api, store)
  registerNavigationEndpoints(api, store)
  registerNotificationEndpoints(api, store)
  registerCollaborationEndpoints(api, store)
  registerReviewEndpoints(api, store)
  registerAgentEndpoints(api, store)
  registerRunEndpoints(api, store)
  registerStatusSchemeEndpoints(api, store)
  registerFieldAccessEndpoints(api, store)
}
