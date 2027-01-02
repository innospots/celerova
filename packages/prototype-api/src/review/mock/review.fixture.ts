import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createReviewFixture() {
  return {
    artifact: cloneFixtureSlice(PROTOTYPE_SEED.artifact),
    review: cloneFixtureSlice(PROTOTYPE_SEED.review),
  }
}
