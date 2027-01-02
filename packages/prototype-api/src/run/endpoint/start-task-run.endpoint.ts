import type { ApiRegistry } from '@comlino/service'
import { StartTaskRunContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindStartTaskRunEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, StartTaskRunContract, store, ({ actorId, params, body }) =>
    runs.startForTask(String(params.id), actorId, body),
  )
}
