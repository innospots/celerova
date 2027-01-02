import type { ApiRegistry } from '@comlino/service'
import { UpdateSavedQueryContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { SavedQueryStore } from '../mock/saved-query.store.js'

export function bindUpdateSavedQueryEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const saved = new SavedQueryStore(store)
  bindContract(api, UpdateSavedQueryContract, store, ({ actorId, params, body }) =>
    saved.update(actorId, String(params.id), body),
  )
}
