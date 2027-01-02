import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createLabelFixture() {
  return {
    label: cloneFixtureSlice(PROTOTYPE_SEED.label),
  }
}
