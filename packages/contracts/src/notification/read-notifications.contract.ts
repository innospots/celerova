import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { NOTIFICATION_RESOURCES } from '../shared/resources.js'

export const ReadNotificationsContract = defineContract({
  operationId: 'celerova.notification.read',
  feature: 'notification',
  method: 'POST',
  path: '/api/v1/notifications/read',
  summary: '批量已读',
  access: workspaceAccess(NOTIFICATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: Type.Object(
    { ok: Type.Optional(Type.Boolean()), updated: Type.Optional(Type.Integer()) },
    { additionalProperties: true },
  ),
  errors: Errors,
})
