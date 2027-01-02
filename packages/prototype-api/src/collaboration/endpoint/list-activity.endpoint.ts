import type { ApiRegistry } from '@comlino/service'
import { ListActivityContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindListActivityEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, ListActivityContract, store, ({ params, query }) =>
    collaboration.listActivity(String(params.id), query),
  )
}
