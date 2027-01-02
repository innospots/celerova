import type { ApiRegistry } from '@comlino/service'
import { DeleteMilestoneContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindDeleteMilestoneEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, DeleteMilestoneContract, store, ({ params, body }) =>
    milestones.archive(String(params.id), body),
  )
}
