import type { ApiRegistry } from '@comlino/service'
import { GetCommentHistoryContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { CollaborationStore } from '../mock/collaboration.store.js'

export function bindGetCommentHistoryEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const collaboration = new CollaborationStore(store)
  bindContract(api, GetCommentHistoryContract, store, ({ params }) =>
    collaboration.commentHistory(String(params.id), String(params.commentId)),
  )
}
