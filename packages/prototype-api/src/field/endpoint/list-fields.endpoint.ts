import type { ApiRegistry } from '@comlino/service'
import { ListFieldsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldStore } from '../mock/field.store.js'

export function bindListFieldsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fields = new FieldStore(store)
  bindContract(api, ListFieldsContract, store, ({ query }) => fields.list(query))
}
