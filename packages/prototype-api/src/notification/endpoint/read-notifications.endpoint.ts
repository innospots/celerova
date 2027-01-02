import type { ApiRegistry } from '@comlino/service'
import { ReadNotificationsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NotificationStore } from '../mock/notification.store.js'

export function bindReadNotificationsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const notifications = new NotificationStore(store)
  bindContract(api, ReadNotificationsContract, store, ({ actorId, body }) =>
    notifications.readMany(actorId, body),
  )
}
