import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateLabelEndpoint } from './create-label.endpoint.js'
import { bindGetTaskLabelsEndpoint } from './get-task-labels.endpoint.js'
import { bindListLabelsEndpoint } from './list-labels.endpoint.js'
import { bindReplaceTaskLabelsEndpoint } from './replace-task-labels.endpoint.js'
import { bindUpdateLabelEndpoint } from './update-label.endpoint.js'

export function registerLabelEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListLabelsEndpoint(api, store)
  bindCreateLabelEndpoint(api, store)
  bindUpdateLabelEndpoint(api, store)
  bindGetTaskLabelsEndpoint(api, store)
  bindReplaceTaskLabelsEndpoint(api, store)
}
