import type { ApiRegistry } from '@comlino/service'
import type { ProbeItemStore } from '../mock/probe-item.store.js'
import { registerCreateProbeItemEndpoint } from './create-probe-item.endpoint.js'
import { registerListProbeItemsEndpoint } from './list-probe-items.endpoint.js'

export function registerProbeEndpoints(
  api: ApiRegistry,
  store: ProbeItemStore,
): void {
  registerListProbeItemsEndpoint(api, store)
  registerCreateProbeItemEndpoint(api, store)
}
