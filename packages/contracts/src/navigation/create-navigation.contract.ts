import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { NAVIGATION_RESOURCES } from '../shared/resources.js'
import { NavigationResponseSchema } from './navigation.schema.js'

export const CreateNavigationContract = defineContract({
  operationId: 'celerova.navigation.create',
  feature: 'navigation',
  method: 'POST',
  path: '/api/v1/navigation',
  summary: '创建固定导航',
  access: workspaceAccess(NAVIGATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: NavigationResponseSchema,
  errors: Errors,
  successStatus: 201,
})
