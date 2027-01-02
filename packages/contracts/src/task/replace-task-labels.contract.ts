import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskLabelsResponseSchema } from './task.schema.js'

export const ReplaceTaskLabelsContract = defineContract({
  operationId: 'celerova.task.replace-labels',
  feature: 'task',
  method: 'PUT',
  path: '/api/v1/tasks/:id/labels',
  summary: '替换任务标签',
  access: workspaceAccess(TASK_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: TaskLabelsResponseSchema,
  errors: Errors,
})
