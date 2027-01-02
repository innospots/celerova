import { GetNotificationPreferencesContract } from './get-notification-preferences.contract.js'
import { ListNotificationsContract } from './list-notifications.contract.js'
import { ReadNotificationsContract } from './read-notifications.contract.js'
import { UpdateNotificationPreferencesContract } from './update-notification-preferences.contract.js'
import { UpdateNotificationContract } from './update-notification.contract.js'

export * from './notification.schema.js'
export { GetNotificationPreferencesContract } from './get-notification-preferences.contract.js'
export { ListNotificationsContract } from './list-notifications.contract.js'
export { ReadNotificationsContract } from './read-notifications.contract.js'
export { UpdateNotificationPreferencesContract } from './update-notification-preferences.contract.js'
export { UpdateNotificationContract } from './update-notification.contract.js'

export const NOTIFICATION_CONTRACTS = [
  ListNotificationsContract,
  UpdateNotificationContract,
  GetNotificationPreferencesContract,
  UpdateNotificationPreferencesContract,
  ReadNotificationsContract,
] as const
