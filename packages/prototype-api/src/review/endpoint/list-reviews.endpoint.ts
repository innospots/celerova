import type { ApiRegistry } from '@comlino/service'
import { ListReviewsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ReviewStore } from '../mock/review.store.js'

export function bindListReviewsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const review = new ReviewStore(store)
  bindContract(api, ListReviewsContract, store, ({ params, query }) =>
    review.listReviews(String(params.id), query),
  )
}
