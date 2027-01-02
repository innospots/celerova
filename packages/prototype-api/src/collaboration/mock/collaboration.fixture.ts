import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createCollaborationFixture() {
  return {
    activity: cloneFixtureSlice(PROTOTYPE_SEED.activity),
    comment: cloneFixtureSlice(PROTOTYPE_SEED.comment),
    comment_mention: cloneFixtureSlice(PROTOTYPE_SEED.comment_mention),
    comment_revision: cloneFixtureSlice(PROTOTYPE_SEED.comment_revision),
    relation: cloneFixtureSlice(PROTOTYPE_SEED.relation),
  }
}
