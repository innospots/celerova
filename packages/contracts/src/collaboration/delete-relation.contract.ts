import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, OkSchema } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { RelationParamsSchema } from './collaboration.schema.js'

export const DeleteRelationContract = defineContract({
  operationId: 'celerova.collaboration.delete-relation',
  feature: 'collaboration',
  method: 'DELETE',
  path: '/api/v1/tasks/:id/relations/:relationId',
  summary: '删除任务关系',
  access: workspaceAccess(COLLABORATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: RelationParamsSchema, body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
