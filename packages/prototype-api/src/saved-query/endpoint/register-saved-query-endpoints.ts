import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateSavedQueryEndpoint } from './create-saved-query.endpoint.js'
import { bindDeleteSavedQueryEndpoint } from './delete-saved-query.endpoint.js'
import { bindExecuteSavedQueryEndpoint } from './execute-saved-query.endpoint.js'
import { bindGetSavedQueryEndpoint } from './get-saved-query.endpoint.js'
import { bindListSavedQueriesEndpoint } from './list-saved-queries.endpoint.js'
import { bindUpdateSavedQueryEndpoint } from './update-saved-query.endpoint.js'

export function registerSavedQueryEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListSavedQueriesEndpoint(api, store)
  bindCreateSavedQueryEndpoint(api, store)
  bindGetSavedQueryEndpoint(api, store)
  bindUpdateSavedQueryEndpoint(api, store)
  bindDeleteSavedQueryEndpoint(api, store)
  bindExecuteSavedQueryEndpoint(api, store)
}
