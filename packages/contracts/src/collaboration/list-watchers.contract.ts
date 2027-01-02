import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { TaskParamsSchema } from './collaboration.schema.js'

export const ListWatchersContract = defineContract({
  operationId: 'celerova.collaboration.list-watchers',
  feature: 'collaboration',
  method: 'GET',
  path: '/api/v1/tasks/:id/watchers',
  summary: '列出关注者',
  access: workspaceAccess(COLLABORATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, query: QuerySchema },
  response: Type.Object({ watchers: Type.Array(Type.Record(Type.String(), Type.Unknown())) }, { additionalProperties: true }),
  errors: ReadErrors,
})
