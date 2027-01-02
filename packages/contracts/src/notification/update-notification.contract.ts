import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { NOTIFICATION_RESOURCES } from '../shared/resources.js'
import { NotificationSchema } from './notification.schema.js'

export const UpdateNotificationContract = defineContract({
  operationId: 'celerova.notification.update',
  feature: 'notification',
  method: 'PATCH',
  path: '/api/v1/notifications/:id',
  summary: '更新通知状态',
  access: workspaceAccess(NOTIFICATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: Type.Object(
    { ok: Type.Optional(Type.Boolean()), notification: Type.Optional(NotificationSchema) },
    { additionalProperties: true },
  ),
  errors: Errors,
})
