import type { ApiRegistry } from '@comlino/service'
import { AddMilestoneTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindAddMilestoneTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, AddMilestoneTaskContract, store, ({ actorId, params, body }) =>
    milestones.addTask(actorId, String(params.id), body),
  )
}
