import type { ApiRegistry } from '@comlino/service'
import { ListCommentsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindListCommentsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, ListCommentsContract, store, ({ params, query }) =>
    collaboration.listComments(String(params.id), query),
  )
}
