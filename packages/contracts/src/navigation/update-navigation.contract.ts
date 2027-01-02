import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { NAVIGATION_RESOURCES } from '../shared/resources.js'
import { NavigationResponseSchema } from './navigation.schema.js'

export const UpdateNavigationContract = defineContract({
  operationId: 'celerova.navigation.update',
  feature: 'navigation',
  method: 'PATCH',
  path: '/api/v1/navigation/:id',
  summary: '更新固定导航',
  access: workspaceAccess(NAVIGATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: NavigationResponseSchema,
  errors: Errors,
})
