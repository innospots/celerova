import type { ApiRegistry } from '@comlino/service'
import { UpdateMilestoneTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindUpdateMilestoneTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, UpdateMilestoneTaskContract, store, ({ actorId, params, body }) =>
    milestones.updateTask(actorId, String(params.id), String(params.taskId), body),
  )
}
