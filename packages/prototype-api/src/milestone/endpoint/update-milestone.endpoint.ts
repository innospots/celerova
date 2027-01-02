import type { ApiRegistry } from '@comlino/service'
import { UpdateMilestoneContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindUpdateMilestoneEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, UpdateMilestoneContract, store, ({ actorId, params, body }) =>
    milestones.update(actorId, String(params.id), body),
  )
}
