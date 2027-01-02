import type { ApiRegistry } from '@comlino/service'
import { CreateLabelContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { LabelStore } from '../mock/label.store.js'

export function bindCreateLabelEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const labels = new LabelStore(store)
  bindContract(api, CreateLabelContract, store, ({ body }) => labels.create(body))
}
