import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createSavedQueryFixture() {
  return {
    saved_query: cloneFixtureSlice(PROTOTYPE_SEED.saved_query),
  }
}
