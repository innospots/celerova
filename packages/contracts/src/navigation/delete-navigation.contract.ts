import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema, OkSchema } from '../shared/schemas.js'
import { NAVIGATION_RESOURCES } from '../shared/resources.js'

export const DeleteNavigationContract = defineContract({
  operationId: 'celerova.navigation.delete',
  feature: 'navigation',
  method: 'DELETE',
  path: '/api/v1/navigation/:id',
  summary: '删除固定导航',
  access: workspaceAccess(NAVIGATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
