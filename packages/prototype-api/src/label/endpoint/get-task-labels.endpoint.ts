import type { ApiRegistry } from '@comlino/service'
import { GetTaskLabelsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { LabelStore } from '../mock/label.store.js'

export function bindGetTaskLabelsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const labels = new LabelStore(store)
  bindContract(api, GetTaskLabelsContract, store, ({ params }) =>
    labels.getForTask(String(params.id)),
  )
}
