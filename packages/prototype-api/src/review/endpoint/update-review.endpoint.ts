import type { ApiRegistry } from '@comlino/service'
import { UpdateReviewContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ReviewStore } from '../mock/review.store.js'

export function bindUpdateReviewEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const review = new ReviewStore(store)
  bindContract(api, UpdateReviewContract, store, ({ actorId, params, body }) =>
    review.updateReview(
      String(params.id),
      String(params.reviewId),
      actorId,
      body,
    ),
  )
}
