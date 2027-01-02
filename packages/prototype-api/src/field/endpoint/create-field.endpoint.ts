import type { ApiRegistry } from '@comlino/service'
import { CreateFieldContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldStore } from '../mock/field.store.js'

export function bindCreateFieldEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fields = new FieldStore(store)
  bindContract(api, CreateFieldContract, store, ({ body }) => fields.create(body))
}
