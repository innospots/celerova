import type { ApiRegistry } from '@comlino/service'
import { UpdateLabelContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { LabelStore } from '../mock/label.store.js'

export function bindUpdateLabelEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const labels = new LabelStore(store)
  bindContract(api, UpdateLabelContract, store, ({ params, body }) =>
    labels.update(String(params.id), body),
  )
}
