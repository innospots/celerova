import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { SAVED_QUERY_RESOURCES } from '../shared/resources.js'
import { SavedQueryResponseSchema } from './saved-query.schema.js'

export const GetSavedQueryContract = defineContract({
  operationId: 'celerova.saved-query.get',
  feature: 'saved-query',
  method: 'GET',
  path: '/api/v1/saved-queries/:id',
  summary: '读取保存视图',
  access: workspaceAccess(SAVED_QUERY_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: SavedQueryResponseSchema,
  errors: ReadErrors,
})
