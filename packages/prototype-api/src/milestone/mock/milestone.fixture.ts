import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createMilestoneFixture() {
  return {
    milestone: cloneFixtureSlice(PROTOTYPE_SEED.milestone),
    milestone_task: cloneFixtureSlice(PROTOTYPE_SEED.milestone_task),
  }
}
