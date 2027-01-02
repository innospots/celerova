import type { ApiRegistry } from '@comlino/service'
import { DeleteTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindDeleteTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, DeleteTaskContract, store, ({ actorId, params, body }) =>
    tasks.delete(String(params.id), actorId, body),
  )
}
