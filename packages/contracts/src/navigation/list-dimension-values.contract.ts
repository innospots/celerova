import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { NAVIGATION_RESOURCES } from '../shared/resources.js'
import { DimensionValuesResponseSchema } from './navigation.schema.js'

export const ListDimensionValuesContract = defineContract({
  operationId: 'celerova.navigation.list-dimension-values',
  feature: 'navigation',
  method: 'GET',
  path: '/api/v1/navigation/dimension-values',
  summary: '读取维度值',
  access: workspaceAccess(NAVIGATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: DimensionValuesResponseSchema,
  errors: ReadErrors,
})
