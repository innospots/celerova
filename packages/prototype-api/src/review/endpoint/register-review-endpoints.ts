import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateArtifactEndpoint } from './create-artifact.endpoint.js'
import { bindCreateReviewEndpoint } from './create-review.endpoint.js'
import { bindListArtifactsEndpoint } from './list-artifacts.endpoint.js'
import { bindListReviewsEndpoint } from './list-reviews.endpoint.js'
import { bindUpdateReviewEndpoint } from './update-review.endpoint.js'

export function registerReviewEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListReviewsEndpoint(api, store)
  bindCreateReviewEndpoint(api, store)
  bindUpdateReviewEndpoint(api, store)
  bindListArtifactsEndpoint(api, store)
  bindCreateArtifactEndpoint(api, store)
}
