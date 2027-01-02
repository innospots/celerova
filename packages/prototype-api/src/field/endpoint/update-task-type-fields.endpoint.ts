import type { ApiRegistry } from '@comlino/service'
import { UpdateTaskTypeFieldsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldStore } from '../mock/field.store.js'

export function bindUpdateTaskTypeFieldsEndpoint(
  api: ApiRegistry,
  store: PrototypeStore,
): void {
  const fields = new FieldStore(store)
  bindContract(api, UpdateTaskTypeFieldsContract, store, ({ params, body }) =>
    fields.setTypeBindings(String(params.typeId), body),
  )
}
