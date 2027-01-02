import type { ApiRegistry } from '@comlino/service'
import { DeleteNavigationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NavigationStore } from '../mock/navigation.store.js'

export function bindDeleteNavigationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const navigation = new NavigationStore(store)
  bindContract(api, DeleteNavigationContract, store, ({ params }) =>
    navigation.delete(String(params.id)),
  )
}
