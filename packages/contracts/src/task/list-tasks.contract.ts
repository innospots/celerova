import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskQueryResponseSchema } from './task.schema.js'

export const ListTasksContract = defineContract({
  operationId: 'celerova.task.list',
  feature: 'task',
  method: 'GET',
  path: '/api/v1/tasks',
  summary: '列出任务',
  access: workspaceAccess(TASK_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: TaskQueryResponseSchema,
  errors: ReadErrors,
})
