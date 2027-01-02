import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindAddMilestoneTaskEndpoint } from './add-milestone-task.endpoint.js'
import { bindCreateMilestoneEndpoint } from './create-milestone.endpoint.js'
import { bindDeleteMilestoneEndpoint } from './delete-milestone.endpoint.js'
import { bindGetMilestoneEndpoint } from './get-milestone.endpoint.js'
import { bindListMilestoneTasksEndpoint } from './list-milestone-tasks.endpoint.js'
import { bindListMilestonesEndpoint } from './list-milestones.endpoint.js'
import { bindRemoveMilestoneTaskEndpoint } from './remove-milestone-task.endpoint.js'
import { bindUpdateMilestoneEndpoint } from './update-milestone.endpoint.js'
import { bindUpdateMilestoneTaskEndpoint } from './update-milestone-task.endpoint.js'

export function registerMilestoneEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListMilestonesEndpoint(api, store)
  bindCreateMilestoneEndpoint(api, store)
  bindGetMilestoneEndpoint(api, store)
  bindUpdateMilestoneEndpoint(api, store)
  bindDeleteMilestoneEndpoint(api, store)
  bindListMilestoneTasksEndpoint(api, store)
  bindAddMilestoneTaskEndpoint(api, store)
  bindUpdateMilestoneTaskEndpoint(api, store)
  bindRemoveMilestoneTaskEndpoint(api, store)
}
