import type { ApiRegistry } from '@comlino/service'
import { UpdateNotificationPreferencesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NotificationStore } from '../mock/notification.store.js'

export function bindUpdateNotificationPreferencesEndpoint(
  api: ApiRegistry,
  store: PrototypeStore,
): void {
  const notifications = new NotificationStore(store)
  bindContract(api, UpdateNotificationPreferencesContract, store, ({ actorId, body }) =>
    notifications.updatePreferences(actorId, body),
  )
}
