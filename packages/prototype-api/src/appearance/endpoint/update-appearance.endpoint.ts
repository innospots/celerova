import type { ApiRegistry } from '@comlino/service'
import { UpdateAppearanceContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AppearanceStore } from '../mock/appearance.store.js'

export function bindUpdateAppearanceEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const appearance = new AppearanceStore(store)
  bindContract(api, UpdateAppearanceContract, store, ({ body }) => appearance.update(body))
}
