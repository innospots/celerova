import type { ApiRegistry } from '@comlino/service'
import { ListProbeItemsContract } from '../../../contracts/probe/index.js'
import type { ProbeItemStore } from '../mock/probe-item.store.js'
import { registerProbeRoute } from './register-probe-route.js'

export function registerListProbeItemsEndpoint(
  api: ApiRegistry,
  store: ProbeItemStore,
): void {
  registerProbeRoute(api, ListProbeItemsContract, () => {
    const items = store.list()
    return { items, total: items.length }
  })
}
