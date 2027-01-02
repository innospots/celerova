import type { ApiRegistry } from '@comlino/service'
import { ListMilestonesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindListMilestonesEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, ListMilestonesContract, store, ({ query }) => milestones.list(query))
}
