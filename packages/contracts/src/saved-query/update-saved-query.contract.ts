import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { SAVED_QUERY_RESOURCES } from '../shared/resources.js'
import { SavedQueryResponseSchema } from './saved-query.schema.js'

export const UpdateSavedQueryContract = defineContract({
  operationId: 'celerova.saved-query.update',
  feature: 'saved-query',
  method: 'PATCH',
  path: '/api/v1/saved-queries/:id',
  summary: '更新保存视图',
  access: workspaceAccess(SAVED_QUERY_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: SavedQueryResponseSchema,
  errors: Errors,
})
