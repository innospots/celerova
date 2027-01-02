import type { ApiRegistry } from '@comlino/service'
import { CreateCommentContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindCreateCommentEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, CreateCommentContract, store, ({ actorId, params, body }) =>
    collaboration.createComment(String(params.id), actorId, body),
  )
}
