import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { SAVED_QUERY_RESOURCES } from '../shared/resources.js'
import { SavedQueryResponseSchema } from './saved-query.schema.js'

export const CreateSavedQueryContract = defineContract({
  operationId: 'celerova.saved-query.create',
  feature: 'saved-query',
  method: 'POST',
  path: '/api/v1/saved-queries',
  summary: '创建保存视图',
  access: workspaceAccess(SAVED_QUERY_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: SavedQueryResponseSchema,
  errors: Errors,
  successStatus: 201,
})
