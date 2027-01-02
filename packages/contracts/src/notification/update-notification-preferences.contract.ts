import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { NOTIFICATION_RESOURCES } from '../shared/resources.js'
import { NotificationPreferencesSchema } from './notification.schema.js'

export const UpdateNotificationPreferencesContract = defineContract({
  operationId: 'celerova.notification.update-preferences',
  feature: 'notification',
  method: 'PUT',
  path: '/api/v1/notifications/preferences',
  summary: '更新通知偏好',
  access: workspaceAccess(NOTIFICATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: Type.Object(
    { preferences: NotificationPreferencesSchema },
    { additionalProperties: true },
  ),
  errors: Errors,
})
