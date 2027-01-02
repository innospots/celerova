import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindListCapabilitiesEndpoint } from './list-capabilities.endpoint.js'

export function registerCapabilityEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListCapabilitiesEndpoint(api, store)
}
