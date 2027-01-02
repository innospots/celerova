import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunSchema } from './run.schema.js'

export const GetRunContextContract = defineContract({
  operationId: 'celerova.run.get-context',
  feature: 'run',
  method: 'GET',
  path: '/api/v1/runs/:id/context',
  summary: '读取运行上下文',
  access: workspaceAccess(RUN_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: Type.Object(
    { run: RunSchema, task: Type.Optional(Type.Record(Type.String(), Type.Unknown())) },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
