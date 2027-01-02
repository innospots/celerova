import type { ApiRegistry } from '@comlino/service'
import { ClaimNextRunContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindClaimNextRunEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, ClaimNextRunContract, store, ({ body }) => runs.claimNext(body))
}
