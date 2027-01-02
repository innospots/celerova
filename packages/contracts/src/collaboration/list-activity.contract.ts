import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { ActivitySchema, TaskParamsSchema } from './collaboration.schema.js'

export const ListActivityContract = defineContract({
  operationId: 'celerova.collaboration.list-activity',
  feature: 'collaboration',
  method: 'GET',
  path: '/api/v1/tasks/:id/activity',
  summary: '读取活动记录',
  access: workspaceAccess(COLLABORATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, query: QuerySchema },
  response: Type.Object(
    { activities: Type.Array(ActivitySchema), rowCount: Type.Integer() },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
