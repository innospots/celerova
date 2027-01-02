import type { ApiRegistry } from '@comlino/service'
import { CreateMilestoneContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindCreateMilestoneEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, CreateMilestoneContract, store, ({ actorId, body }) =>
    milestones.create(actorId, body),
  )
}
