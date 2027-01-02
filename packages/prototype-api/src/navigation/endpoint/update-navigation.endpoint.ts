import type { ApiRegistry } from '@comlino/service'
import { UpdateNavigationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NavigationStore } from '../mock/navigation.store.js'

export function bindUpdateNavigationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const navigation = new NavigationStore(store)
  bindContract(api, UpdateNavigationContract, store, ({ params, body }) =>
    navigation.update(String(params.id), body),
  )
}
