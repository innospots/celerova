import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, OkSchema } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'

export const CommandTaskContract = defineContract({
  operationId: 'celerova.task.command',
  feature: 'task',
  method: 'POST',
  path: '/api/v1/tasks/commands',
  summary: '执行任务命令',
  access: workspaceAccess(TASK_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
