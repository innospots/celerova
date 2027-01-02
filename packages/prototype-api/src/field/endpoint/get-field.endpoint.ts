import type { ApiRegistry } from '@comlino/service'
import { GetFieldContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldStore } from '../mock/field.store.js'

export function bindGetFieldEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fields = new FieldStore(store)
  bindContract(api, GetFieldContract, store, ({ params }) => fields.get(String(params.id)))
}
