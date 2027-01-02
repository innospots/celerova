import type { ApiRegistry } from '@comlino/service'
import { UpdateFieldContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldStore } from '../mock/field.store.js'

export function bindUpdateFieldEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fields = new FieldStore(store)
  bindContract(api, UpdateFieldContract, store, ({ params, body }) =>
    fields.update(String(params.id), body),
  )
}
