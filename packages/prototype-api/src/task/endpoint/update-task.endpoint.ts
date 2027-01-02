import type { ApiRegistry } from '@comlino/service'
import { UpdateTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindUpdateTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, UpdateTaskContract, store, ({ actorId, params, body }) =>
    tasks.update(String(params.id), actorId, body),
  )
}
