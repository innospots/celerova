import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskQueryResponseSchema } from './task.schema.js'

export const QueryTasksContract = defineContract({
  operationId: 'celerova.task.query',
  feature: 'task',
  method: 'POST',
  path: '/api/v1/tasks/query',
  summary: '查询任务',
  access: workspaceAccess(TASK_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: TaskQueryResponseSchema,
  errors: Errors,
})
