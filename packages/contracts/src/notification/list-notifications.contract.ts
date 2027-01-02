import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { NOTIFICATION_RESOURCES } from '../shared/resources.js'
import { NotificationListResponseSchema } from './notification.schema.js'

export const ListNotificationsContract = defineContract({
  operationId: 'celerova.notification.list',
  feature: 'notification',
  method: 'GET',
  path: '/api/v1/notifications',
  summary: '列出通知',
  access: workspaceAccess(NOTIFICATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: NotificationListResponseSchema,
  errors: ReadErrors,
})
