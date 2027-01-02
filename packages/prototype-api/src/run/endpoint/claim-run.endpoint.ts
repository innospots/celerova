import type { ApiRegistry } from '@comlino/service'
import { ClaimRunContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindClaimRunEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, ClaimRunContract, store, ({ params, body }) =>
    runs.claim(String(params.id), body),
  )
}
