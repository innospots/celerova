import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createProjectFixture() {
  return {
    project: cloneFixtureSlice(PROTOTYPE_SEED.project),
    project_member: cloneFixtureSlice(PROTOTYPE_SEED.project_member),
  }
}
