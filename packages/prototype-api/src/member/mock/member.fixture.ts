import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createMemberFixture() {
  return {
    principal: cloneFixtureSlice(PROTOTYPE_SEED.principal),
    membership: cloneFixtureSlice(PROTOTYPE_SEED.membership),
  }
}
