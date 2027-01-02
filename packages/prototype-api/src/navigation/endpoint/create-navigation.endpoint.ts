import type { ApiRegistry } from '@comlino/service'
import { CreateNavigationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NavigationStore } from '../mock/navigation.store.js'

export function bindCreateNavigationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const navigation = new NavigationStore(store)
  bindContract(api, CreateNavigationContract, store, ({ actorId, body }) =>
    navigation.create(actorId, body),
  )
}
