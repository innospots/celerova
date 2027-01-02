import type { ApiRegistry } from '@comlino/service'
import { ListMilestoneTasksContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { MilestoneStore } from '../mock/milestone.store.js'

export function bindListMilestoneTasksEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const milestones = new MilestoneStore(store)
  bindContract(api, ListMilestoneTasksContract, store, ({ params, query }) =>
    milestones.listTasks(String(params.id), query),
  )
}
