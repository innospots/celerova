import type { ApiRegistry } from '@comlino/service'
import { DeleteRelationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindDeleteRelationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, DeleteRelationContract, store, ({ params }) =>
    collaboration.deleteRelation(String(params.id), String(params.relationId)),
  )
}
