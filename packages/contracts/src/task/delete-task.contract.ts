import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema, OkSchema } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'

export const DeleteTaskContract = defineContract({
  operationId: 'celerova.task.delete',
  feature: 'task',
  method: 'DELETE',
  path: '/api/v1/tasks/:id',
  summary: '删除任务',
  access: workspaceAccess(TASK_RESOURCES.delete),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
