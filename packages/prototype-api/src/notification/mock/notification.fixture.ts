import { cloneFixtureSlice } from '../../shared/mock/fixture-slice.js'
import { PROTOTYPE_SEED } from '../../shared/mock/seed.generated.js'

export function createNotificationFixture() {
  return {
    notification: cloneFixtureSlice(PROTOTYPE_SEED.notification),
    notification_preference: cloneFixtureSlice(PROTOTYPE_SEED.notification_preference),
  }
}
