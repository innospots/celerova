import type { ApiRegistry } from '@comlino/service'
import { CreateArtifactContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ReviewStore } from '../mock/review.store.js'

export function bindCreateArtifactEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const review = new ReviewStore(store)
  bindContract(api, CreateArtifactContract, store, ({ actorId, params, body }) =>
    review.createArtifact(String(params.id), actorId, body),
  )
}
