import type { ApiRegistry } from '@comlino/service'
import { WatchTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindWatchTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, WatchTaskContract, store, ({ actorId, params }) =>
    collaboration.watch(String(params.id), actorId),
  )
}
