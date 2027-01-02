import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { SAVED_QUERY_RESOURCES } from '../shared/resources.js'
import { SavedQueryExecutionResponseSchema } from './saved-query.schema.js'

export const ExecuteSavedQueryContract = defineContract({
  operationId: 'celerova.saved-query.execute',
  feature: 'saved-query',
  method: 'POST',
  path: '/api/v1/saved-queries/:id/execute',
  summary: '执行保存视图',
  access: workspaceAccess(SAVED_QUERY_RESOURCES.execute),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: SavedQueryExecutionResponseSchema,
  errors: Errors,
})
