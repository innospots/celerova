import type { ApiRegistry } from '@comlino/service'
import { ListNavigationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NavigationStore } from '../mock/navigation.store.js'

export function bindListNavigationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const navigation = new NavigationStore(store)
  bindContract(api, ListNavigationContract, store, ({ actorId, query }) =>
    navigation.list(actorId, query),
  )
}
