import type { ApiRegistry } from '@comlino/service'
import { HeartbeatRunContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { RunStore } from '../mock/run.store.js'

export function bindHeartbeatRunEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const runs = new RunStore(store)
  bindContract(api, HeartbeatRunContract, store, ({ params, body }) =>
    runs.heartbeat(String(params.id), body),
  )
}
