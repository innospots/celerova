import type { ApiRegistry } from '@comlino/service'
import { ExecuteSavedQueryContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { SavedQueryStore } from '../mock/saved-query.store.js'

export function bindExecuteSavedQueryEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const saved = new SavedQueryStore(store)
  bindContract(api, ExecuteSavedQueryContract, store, ({ actorId, params, body }) =>
    saved.execute(actorId, String(params.id), body),
  )
}
