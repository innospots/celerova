import type { ApiRegistry } from '@comlino/service'
import { UpdateFieldAccessContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldAccessStore } from '../mock/field-access.store.js'

export function bindUpdateFieldAccessEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fieldAccess = new FieldAccessStore(store)
  bindContract(api, UpdateFieldAccessContract, store, ({ body }) => fieldAccess.update(body))
}
