import type { ApiRegistry } from '@comlino/service'
import { ListDimensionValuesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NavigationStore } from '../mock/navigation.store.js'

export function bindListDimensionValuesEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const navigation = new NavigationStore(store)
  bindContract(api, ListDimensionValuesContract, store, ({ actorId, query }) =>
    navigation.dimensionValues(actorId, query),
  )
}
