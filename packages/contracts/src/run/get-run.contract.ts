import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunResponseSchema } from './run.schema.js'

export const GetRunContract = defineContract({
  operationId: 'celerova.run.get',
  feature: 'run',
  method: 'GET',
  path: '/api/v1/runs/:id',
  summary: '读取运行记录',
  access: workspaceAccess(RUN_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: RunResponseSchema,
  errors: ReadErrors,
})
