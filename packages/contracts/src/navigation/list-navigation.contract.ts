import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { NAVIGATION_RESOURCES } from '../shared/resources.js'
import { NavigationListResponseSchema } from './navigation.schema.js'

export const ListNavigationContract = defineContract({
  operationId: 'celerova.navigation.list',
  feature: 'navigation',
  method: 'GET',
  path: '/api/v1/navigation',
  summary: '列出固定导航',
  access: workspaceAccess(NAVIGATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: NavigationListResponseSchema,
  errors: ReadErrors,
})
