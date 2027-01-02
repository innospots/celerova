import type { ApiRegistry } from '@comlino/service'
import { ListSavedQueriesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { SavedQueryStore } from '../mock/saved-query.store.js'

export function bindListSavedQueriesEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const saved = new SavedQueryStore(store)
  bindContract(api, ListSavedQueriesContract, store, ({ actorId, query }) =>
    saved.list(actorId, query),
  )
}
