import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunListResponseSchema } from './run.schema.js'

export const ListRunsContract = defineContract({
  operationId: 'celerova.run.list',
  feature: 'run',
  method: 'GET',
  path: '/api/v1/runs',
  summary: '列出运行记录',
  access: workspaceAccess(RUN_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: RunListResponseSchema,
  errors: ReadErrors,
})
