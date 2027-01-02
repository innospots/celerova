import type { ApiRegistry } from '@comlino/service'
import { ControlRunContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindControlRunEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, ControlRunContract, store, ({ params, body }) =>
    runs.control(String(params.id), body),
  )
}
