import type { ApiRegistry } from '@comlino/service'
import { UpdateNotificationContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { NotificationStore } from '../mock/notification.store.js'

export function bindUpdateNotificationEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const notifications = new NotificationStore(store)
  bindContract(api, UpdateNotificationContract, store, ({ actorId, params, body }) =>
    notifications.update(actorId, String(params.id), body),
  )
}
