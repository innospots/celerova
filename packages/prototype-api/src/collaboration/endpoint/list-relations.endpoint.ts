import type { ApiRegistry } from '@comlino/service'
import { ListRelationsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindListRelationsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, ListRelationsContract, store, ({ params }) =>
    collaboration.listRelations(String(params.id)),
  )
}
