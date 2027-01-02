import type { ApiRegistry } from '@comlino/service'
import { CommandTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindCommandTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, CommandTaskContract, store, ({ actorId, body }) => tasks.command(actorId, body))
}
