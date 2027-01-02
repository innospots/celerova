import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createTaskFixture() {
  return {
    task: cloneFixtureSlice(PROTOTYPE_SEED.task),
    task_label: cloneFixtureSlice(PROTOTYPE_SEED.task_label),
    task_participant: cloneFixtureSlice(PROTOTYPE_SEED.task_participant),
  }
}
