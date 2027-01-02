import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { RelationSchema, TaskParamsSchema } from './collaboration.schema.js'

export const CreateRelationContract = defineContract({
  operationId: 'celerova.collaboration.create-relation',
  feature: 'collaboration',
  method: 'POST',
  path: '/api/v1/tasks/:id/relations',
  summary: '创建任务关系',
  access: workspaceAccess(COLLABORATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, body: BodySchema },
  response: Type.Object(
    { relation: RelationSchema, created: Type.Optional(Type.Boolean()) },
    { additionalProperties: true },
  ),
  errors: Errors,
  successStatus: 201,
})
