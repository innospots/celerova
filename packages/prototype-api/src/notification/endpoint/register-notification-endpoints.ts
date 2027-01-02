import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindGetNotificationPreferencesEndpoint } from './get-notification-preferences.endpoint.js'
import { bindListNotificationsEndpoint } from './list-notifications.endpoint.js'
import { bindReadNotificationsEndpoint } from './read-notifications.endpoint.js'
import { bindUpdateNotificationEndpoint } from './update-notification.endpoint.js'
import { bindUpdateNotificationPreferencesEndpoint } from './update-notification-preferences.endpoint.js'

export function registerNotificationEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListNotificationsEndpoint(api, store)
  bindUpdateNotificationEndpoint(api, store)
  bindGetNotificationPreferencesEndpoint(api, store)
  bindUpdateNotificationPreferencesEndpoint(api, store)
  bindReadNotificationsEndpoint(api, store)
}
