import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { CAPABILITY_RESOURCES } from '../shared/resources.js'
import { CapabilitySchema } from './capability.schema.js'

export const ListCapabilitiesContract = defineContract({
  operationId: 'celerova.capability.list',
  feature: 'capability',
  method: 'GET',
  path: '/api/v1/capabilities',
  summary: '读取能力声明',
  access: workspaceAccess(CAPABILITY_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: CapabilitySchema,
  errors: ReadErrors,
})
