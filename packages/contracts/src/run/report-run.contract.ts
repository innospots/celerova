import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunResponseSchema } from './run.schema.js'

export const ReportRunContract = defineContract({
  operationId: 'celerova.run.report',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/runs/:id/report',
  summary: '提交运行报告',
  access: workspaceAccess(RUN_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: RunResponseSchema,
  errors: Errors,
})
