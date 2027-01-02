import type { ApiRegistry } from '@comlino/service'
import { AppendRunEventContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindAppendRunEventEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, AppendRunEventContract, store, ({ params, body }) =>
    runs.appendEvent(String(params.id), body),
  )
}
