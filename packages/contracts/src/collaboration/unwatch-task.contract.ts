import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { TaskParamsSchema } from './collaboration.schema.js'

export const UnwatchTaskContract = defineContract({
  operationId: 'celerova.collaboration.unwatch',
  feature: 'collaboration',
  method: 'DELETE',
  path: '/api/v1/tasks/:id/watch',
  summary: '取消关注任务',
  access: workspaceAccess(COLLABORATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, body: BodySchema },
  response: Type.Object({ ok: Type.Boolean(), watching: Type.Boolean() }, { additionalProperties: true }),
  errors: Errors,
})
