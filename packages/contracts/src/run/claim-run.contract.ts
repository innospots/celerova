import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunSchema } from './run.schema.js'

export const ClaimRunContract = defineContract({
  operationId: 'celerova.run.claim',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/runs/:id/claim',
  summary: '领取运行',
  access: workspaceAccess(RUN_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: Type.Object(
    { ok: Type.Optional(Type.Boolean()), run: RunSchema, leaseToken: Type.Optional(Type.String()) },
    { additionalProperties: true },
  ),
  errors: Errors,
})
