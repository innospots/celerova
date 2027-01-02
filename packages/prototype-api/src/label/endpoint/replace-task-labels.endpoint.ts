import type { ApiRegistry } from '@comlino/service'
import { ReplaceTaskLabelsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { LabelStore } from '../mock/label.store.js'

export function bindReplaceTaskLabelsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const labels = new LabelStore(store)
  bindContract(api, ReplaceTaskLabelsContract, store, ({ params, body }) =>
    labels.replaceForTask(String(params.id), body),
  )
}
