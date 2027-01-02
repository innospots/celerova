import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createWorkspaceFixture() {
  return {
    workspace: cloneFixtureSlice(PROTOTYPE_SEED.workspace),
  }
}
