import type { ApiRegistry } from '@comlino/service'
import { RemoveMilestoneTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindRemoveMilestoneTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, RemoveMilestoneTaskContract, store, ({ actorId, params, body }) =>
    milestones.removeTask(actorId, String(params.id), String(params.taskId), body),
  )
}
