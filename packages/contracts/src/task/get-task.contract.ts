import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskResponseSchema } from './task.schema.js'

export const GetTaskContract = defineContract({
  operationId: 'celerova.task.get',
  feature: 'task',
  method: 'GET',
  path: '/api/v1/tasks/:id',
  summary: '读取任务',
  access: workspaceAccess(TASK_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: TaskResponseSchema,
  errors: ReadErrors,
})
