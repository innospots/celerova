import type { ApiRegistry } from '@comlino/service'
import { UpdateStatusSchemeContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { StatusSchemeStore } from '../mock/status-scheme.store.js'

export function bindUpdateStatusSchemeEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const schemes = new StatusSchemeStore(store)
  bindContract(api, UpdateStatusSchemeContract, store, ({ body }) => schemes.update(body))
}
