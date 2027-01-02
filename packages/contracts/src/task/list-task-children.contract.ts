import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { TASK_RESOURCES } from '../shared/resources.js'
import { TaskSchema } from './task.schema.js'

export const ListTaskChildrenContract = defineContract({
  operationId: 'celerova.task.list-children',
  feature: 'task',
  method: 'GET',
  path: '/api/v1/tasks/:id/children',
  summary: '列出子任务',
  access: workspaceAccess(TASK_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: Type.Object(
    {
      items: Type.Array(TaskSchema),
      summary: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
      rows: Type.Optional(Type.Array(TaskSchema)),
    },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
