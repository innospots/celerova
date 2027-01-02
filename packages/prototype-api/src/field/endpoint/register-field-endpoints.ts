import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateFieldEndpoint } from './create-field.endpoint.js'
import { bindGetFieldEndpoint } from './get-field.endpoint.js'
import { bindGetTaskTypeFieldsEndpoint } from './get-task-type-fields.endpoint.js'
import { bindListFieldsEndpoint } from './list-fields.endpoint.js'
import { bindUpdateFieldEndpoint } from './update-field.endpoint.js'
import { bindUpdateTaskTypeFieldsEndpoint } from './update-task-type-fields.endpoint.js'

export function registerFieldEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListFieldsEndpoint(api, store)
  bindCreateFieldEndpoint(api, store)
  bindGetFieldEndpoint(api, store)
  bindUpdateFieldEndpoint(api, store)
  bindGetTaskTypeFieldsEndpoint(api, store)
  bindUpdateTaskTypeFieldsEndpoint(api, store)
}
