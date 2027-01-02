import type { ApiRegistry } from '@comlino/service'
import { GetMilestoneContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindGetMilestoneEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, GetMilestoneContract, store, ({ params }) =>
    milestones.get(String(params.id)),
  )
}
