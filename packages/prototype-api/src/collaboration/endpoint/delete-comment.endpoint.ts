import type { ApiRegistry } from '@comlino/service'
import { DeleteCommentContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindDeleteCommentEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, DeleteCommentContract, store, ({ actorId, params, body }) =>
    collaboration.deleteComment(
      String(params.id),
      String(params.commentId),
      actorId,
      body,
    ),
  )
}
