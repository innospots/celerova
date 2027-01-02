import type { ApiRegistry } from '@comlino/service'
import { ListWatchersContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindListWatchersEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, ListWatchersContract, store, ({ actorId, params }) =>
    collaboration.listWatchers(String(params.id), actorId),
  )
}
