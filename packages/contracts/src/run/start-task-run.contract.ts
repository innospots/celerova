import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunResponseSchema, RunTaskParamsSchema } from './run.schema.js'

export const StartTaskRunContract = defineContract({
  operationId: 'celerova.run.start-task-run',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/tasks/:id/runs',
  summary: '启动任务运行',
  access: workspaceAccess(RUN_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: RunTaskParamsSchema, body: BodySchema },
  response: RunResponseSchema,
  errors: Errors,
  successStatus: 201,
})
