import type { ApiRegistry } from '@comlino/service'
import { GetTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindGetTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, GetTaskContract, store, ({ params }) => tasks.get(String(params.id)))
}
