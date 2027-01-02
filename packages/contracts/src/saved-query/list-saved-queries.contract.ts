import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { SAVED_QUERY_RESOURCES } from '../shared/resources.js'
import { SavedQueryListResponseSchema } from './saved-query.schema.js'

export const ListSavedQueriesContract = defineContract({
  operationId: 'celerova.saved-query.list',
  feature: 'saved-query',
  method: 'GET',
  path: '/api/v1/saved-queries',
  summary: '列出保存视图',
  access: workspaceAccess(SAVED_QUERY_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: SavedQueryListResponseSchema,
  errors: ReadErrors,
})
