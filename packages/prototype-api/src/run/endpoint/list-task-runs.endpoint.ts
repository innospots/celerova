import type { ApiRegistry } from '@comlino/service'
import { ListTaskRunsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindListTaskRunsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, ListTaskRunsContract, store, ({ params }) =>
    runs.listForTask(String(params.id)),
  )
}
