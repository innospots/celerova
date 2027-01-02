import type { ApiRegistry } from '@comlino/service'
import { ListTaskChildrenContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { TaskStore } from '../mock/task.store.js'

export function bindListTaskChildrenEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const tasks = new TaskStore(store)
  bindContract(api, ListTaskChildrenContract, store, ({ params }) =>
    tasks.children(String(params.id)),
  )
}
