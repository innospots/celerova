import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { STATUS_SCHEME_RESOURCES } from '../shared/resources.js'
import { StatusSchemeSchema } from './status-scheme.schema.js'

export const GetStatusSchemeContract = defineContract({
  operationId: 'celerova.status-scheme.get',
  feature: 'status-scheme',
  method: 'GET',
  path: '/api/v1/status-scheme',
  summary: '读取任务状态方案',
  access: workspaceAccess(STATUS_SCHEME_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: StatusSchemeSchema,
  errors: ReadErrors,
})
