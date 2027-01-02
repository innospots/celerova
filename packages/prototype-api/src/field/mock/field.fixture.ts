import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createFieldFixture() {
  return {
    field_def: cloneFixtureSlice(PROTOTYPE_SEED.field_def),
    field_option: cloneFixtureSlice(PROTOTYPE_SEED.field_option),
    type_field: cloneFixtureSlice(PROTOTYPE_SEED.type_field),
  }
}
