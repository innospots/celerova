import type { ApiRegistry } from '@comlino/service'
import { ListLabelsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { LabelStore } from '../mock/label.store.js'

export function bindListLabelsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const labels = new LabelStore(store)
  bindContract(api, ListLabelsContract, store, ({ query }) => labels.list(query))
}
