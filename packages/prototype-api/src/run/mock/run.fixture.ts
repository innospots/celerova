import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createRunFixture() {
  return {
    run: cloneFixtureSlice(PROTOTYPE_SEED.run),
    run_event: cloneFixtureSlice(PROTOTYPE_SEED.run_event),
  }
}
