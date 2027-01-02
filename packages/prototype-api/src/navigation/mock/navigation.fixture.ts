import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createNavigationFixture() {
  return {
    navigation_entry: cloneFixtureSlice(PROTOTYPE_SEED.navigation_entry),
  }
}
