import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunSchema, RunTaskParamsSchema } from './run.schema.js'

export const ListTaskRunsContract = defineContract({
  operationId: 'celerova.run.list-task-runs',
  feature: 'run',
  method: 'GET',
  path: '/api/v1/tasks/:id/runs',
  summary: '列出任务运行记录',
  access: workspaceAccess(RUN_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: RunTaskParamsSchema, query: QuerySchema },
  response: Type.Object(
    { runs: Type.Array(RunSchema), profiles: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))) },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
