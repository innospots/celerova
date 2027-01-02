import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskSchema } from './task.schema.js'

export const CreateTaskContract = defineContract({
  operationId: 'celerova.task.create',
  feature: 'task',
  method: 'POST',
  path: '/api/v1/tasks',
  summary: '创建任务',
  access: workspaceAccess(TASK_RESOURCES.create),
  dataScope: WORKSPACE_SCOPE,
  request: {
    body: Type.Intersect([
      BodySchema,
      Type.Object({ title: Type.String({ minLength: 1 }) }),
    ]),
  },
  response: Type.Object(
    { task: Type.Optional(TaskSchema), id: Type.Optional(Type.String()) },
    { additionalProperties: true },
  ),
  errors: Errors,
  successStatus: 201,
})
