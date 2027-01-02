import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskResponseSchema } from './task.schema.js'

export const UpdateTaskContract = defineContract({
  operationId: 'celerova.task.update',
  feature: 'task',
  method: 'PATCH',
  path: '/api/v1/tasks/:id',
  summary: '更新任务',
  access: workspaceAccess(TASK_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: TaskResponseSchema,
  errors: Errors,
})
