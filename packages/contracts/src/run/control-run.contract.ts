import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunResponseSchema } from './run.schema.js'

export const ControlRunContract = defineContract({
  operationId: 'celerova.run.control',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/runs/:id/control',
  summary: '控制运行',
  access: workspaceAccess(RUN_RESOURCES.control),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: RunResponseSchema,
  errors: Errors,
})
