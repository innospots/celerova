import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema, OkSchema } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'

export const AppendRunEventContract = defineContract({
  operationId: 'celerova.run.append-event',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/runs/:id/events',
  summary: '追加运行事件',
  access: workspaceAccess(RUN_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
