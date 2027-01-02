import type { ApiRegistry } from '@comlino/service'
import { GetTaskTypeFieldsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { FieldStore } from '../mock/field.store.js'

export function bindGetTaskTypeFieldsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const fields = new FieldStore(store)
  bindContract(api, GetTaskTypeFieldsContract, store, ({ params }) =>
    fields.typeBindings(String(params.typeId)),
  )
}
