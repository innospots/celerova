import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindGetStatusSchemeEndpoint } from './get-status-scheme.endpoint.js'
import { bindUpdateStatusSchemeEndpoint } from './update-status-scheme.endpoint.js'

export function registerStatusSchemeEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindGetStatusSchemeEndpoint(api, store)
  bindUpdateStatusSchemeEndpoint(api, store)
}
