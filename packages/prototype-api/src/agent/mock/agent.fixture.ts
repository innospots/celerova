import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createAgentFixture() {
  return {
    agent_profile: cloneFixtureSlice(PROTOTYPE_SEED.agent_profile),
  }
}
