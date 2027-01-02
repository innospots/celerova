import type { ApiRegistry } from '@comlino/service'
import { ListNotificationsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NotificationStore } from '../mock/notification.store.js'

export function bindListNotificationsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const notifications = new NotificationStore(store)
  bindContract(api, ListNotificationsContract, store, ({ actorId, query }) =>
    notifications.list(actorId, query),
  )
}
