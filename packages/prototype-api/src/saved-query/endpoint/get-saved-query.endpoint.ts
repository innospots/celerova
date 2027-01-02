import type { ApiRegistry } from '@comlino/service'
import { GetSavedQueryContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { SavedQueryStore } from '../mock/saved-query.store.js'

export function bindGetSavedQueryEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const saved = new SavedQueryStore(store)
  bindContract(api, GetSavedQueryContract, store, ({ actorId, params }) =>
    saved.get(actorId, String(params.id)),
  )
}
