import type { ApiRegistry } from '@comlino/service'
import { CreateRelationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindCreateRelationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, CreateRelationContract, store, ({ actorId, params, body }) =>
    collaboration.createRelation(String(params.id), actorId, body),
  )
}
