import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { ReadErrors } from '../shared/schemas.js'
import { NOTIFICATION_RESOURCES } from '../shared/resources.js'
import { NotificationPreferencesSchema } from './notification.schema.js'

export const GetNotificationPreferencesContract = defineContract({
  operationId: 'celerova.notification.get-preferences',
  feature: 'notification',
  method: 'GET',
  path: '/api/v1/notifications/preferences',
  summary: '读取通知偏好',
  access: workspaceAccess(NOTIFICATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: {},
  response: Type.Object(
    { preferences: NotificationPreferencesSchema },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
