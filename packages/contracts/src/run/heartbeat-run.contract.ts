import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunResponseSchema } from './run.schema.js'

export const HeartbeatRunContract = defineContract({
  operationId: 'celerova.run.heartbeat',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/runs/:id/heartbeat',
  summary: '运行心跳',
  access: workspaceAccess(RUN_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: RunResponseSchema,
  errors: Errors,
})
