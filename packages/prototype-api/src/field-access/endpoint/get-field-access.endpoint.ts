import type { ApiRegistry } from '@comlino/service'
import { GetFieldAccessContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldAccessStore } from '../mock/field-access.store.js'

export function bindGetFieldAccessEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fieldAccess = new FieldAccessStore(store)
  bindContract(api, GetFieldAccessContract, store, () => fieldAccess.get())
}
