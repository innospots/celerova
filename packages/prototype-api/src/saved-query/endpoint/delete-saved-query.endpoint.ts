import type { ApiRegistry } from '@comlino/service'
import { DeleteSavedQueryContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { SavedQueryStore } from '../mock/saved-query.store.js'

export function bindDeleteSavedQueryEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const saved = new SavedQueryStore(store)
  bindContract(api, DeleteSavedQueryContract, store, ({ actorId, params, body }) =>
    saved.delete(actorId, String(params.id), body),
  )
}
