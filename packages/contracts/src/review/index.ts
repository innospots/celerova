import { CreateArtifactContract } from './create-artifact.contract.js'
import { CreateReviewContract } from './create-review.contract.js'
import { ListArtifactsContract } from './list-artifacts.contract.js'
import { ListReviewsContract } from './list-reviews.contract.js'
import { UpdateReviewContract } from './update-review.contract.js'

export * from './review.schema.js'
export { CreateArtifactContract } from './create-artifact.contract.js'
export { CreateReviewContract } from './create-review.contract.js'
export { ListArtifactsContract } from './list-artifacts.contract.js'
export { ListReviewsContract } from './list-reviews.contract.js'
export { UpdateReviewContract } from './update-review.contract.js'

export const REVIEW_CONTRACTS = [
  ListReviewsContract,
  CreateReviewContract,
  UpdateReviewContract,
  ListArtifactsContract,
  CreateArtifactContract,
] as const
