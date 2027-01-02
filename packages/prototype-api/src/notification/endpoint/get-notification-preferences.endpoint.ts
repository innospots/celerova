import type { ApiRegistry } from '@comlino/service'
import { GetNotificationPreferencesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NotificationStore } from '../mock/notification.store.js'

export function bindGetNotificationPreferencesEndpoint(
  api: ApiRegistry,
  store: PrototypeStore,
): void {
  const notifications = new NotificationStore(store)
  bindContract(api, GetNotificationPreferencesContract, store, ({ actorId }) =>
    notifications.preferences(actorId),
  )
}
