import type { ApiRegistry } from '@comlino/service'
import { QueryTasksContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindQueryTasksEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, QueryTasksContract, store, ({ actorId, body }) => tasks.query(actorId, body))
}
