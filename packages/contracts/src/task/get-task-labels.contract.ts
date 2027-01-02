import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, ReadErrors } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskLabelsResponseSchema } from './task.schema.js'

export const GetTaskLabelsContract = defineContract({
  operationId: 'celerova.task.get-labels',
  feature: 'task',
  method: 'GET',
  path: '/api/v1/tasks/:id/labels',
  summary: '读取任务标签',
  access: workspaceAccess(TASK_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema },
  response: TaskLabelsResponseSchema,
  errors: ReadErrors,
})
