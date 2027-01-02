import type { ApiRegistry } from '@comlino/service'
import { SetTaskParentContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindSetTaskParentEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, SetTaskParentContract, store, ({ actorId, params, body }) =>
    tasks.setParent(String(params.id), actorId, body),
  )
}
