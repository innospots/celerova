import type { ApiRegistry } from '@comlino/service'
import { ListTasksContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindListTasksEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, ListTasksContract, store, ({ actorId, query }) => tasks.list(actorId, query))
}
