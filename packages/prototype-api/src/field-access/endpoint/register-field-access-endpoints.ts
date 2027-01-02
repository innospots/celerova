import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindGetFieldAccessEndpoint } from './get-field-access.endpoint.js'
import { bindUpdateFieldAccessEndpoint } from './update-field-access.endpoint.js'

export function registerFieldAccessEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindGetFieldAccessEndpoint(api, store)
  bindUpdateFieldAccessEndpoint(api, store)
}
