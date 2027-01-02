import type { ApiRegistry } from '@comlino/service'
import { CreateSavedQueryContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { SavedQueryStore } from '../mock/saved-query.store.js'

export function bindCreateSavedQueryEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const saved = new SavedQueryStore(store)
  bindContract(api, CreateSavedQueryContract, store, ({ actorId, body }) =>
    saved.create(actorId, body),
  )
}
