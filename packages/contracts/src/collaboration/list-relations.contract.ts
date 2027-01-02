import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { RelationSchema, TaskParamsSchema } from './collaboration.schema.js'

export const ListRelationsContract = defineContract({
  operationId: 'celerova.collaboration.list-relations',
  feature: 'collaboration',
  method: 'GET',
  path: '/api/v1/tasks/:id/relations',
  summary: '列出任务关系',
  access: workspaceAccess(COLLABORATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, query: QuerySchema },
  response: Type.Object(
    { relations: Type.Array(RelationSchema), rowCount: Type.Optional(Type.Integer()) },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
