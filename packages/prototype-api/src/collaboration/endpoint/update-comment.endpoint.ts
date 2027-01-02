import type { ApiRegistry } from '@comlino/service'
import { UpdateCommentContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindUpdateCommentEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, UpdateCommentContract, store, ({ actorId, params, body }) =>
    collaboration.updateComment(
      String(params.id),
      String(params.commentId),
      actorId,
      body,
    ),
  )
}
