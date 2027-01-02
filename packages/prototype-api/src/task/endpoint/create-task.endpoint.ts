import type { ApiRegistry } from '@comlino/service'
import { CreateTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindCreateTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, CreateTaskContract, store, ({ actorId, body }) => tasks.create(actorId, body))
}
