import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema, OkSchema } from '../shared/schemas.js'
import { SAVED_QUERY_RESOURCES } from '../shared/resources.js'

export const DeleteSavedQueryContract = defineContract({
  operationId: 'celerova.saved-query.delete',
  feature: 'saved-query',
  method: 'DELETE',
  path: '/api/v1/saved-queries/:id',
  summary: '删除保存视图',
  access: workspaceAccess(SAVED_QUERY_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
