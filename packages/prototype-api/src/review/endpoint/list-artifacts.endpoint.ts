import type { ApiRegistry } from '@comlino/service'
import { ListArtifactsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ReviewStore } from '../mock/review.store.js'

export function bindListArtifactsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const review = new ReviewStore(store)
  bindContract(api, ListArtifactsContract, store, ({ params }) =>
    review.listArtifacts(String(params.id)),
  )
}
