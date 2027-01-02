import type { ApiRegistry } from '@comlino/service'
import { GetRunContextContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindGetRunContextEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, GetRunContextContract, store, ({ params }) =>
    runs.context(String(params.id)),
  )
}
