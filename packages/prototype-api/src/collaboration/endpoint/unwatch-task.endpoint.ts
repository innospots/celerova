import type { ApiRegistry } from '@comlino/service'
import { UnwatchTaskContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindUnwatchTaskEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, UnwatchTaskContract, store, ({ actorId, params }) =>
    collaboration.unwatch(String(params.id), actorId),
  )
}
