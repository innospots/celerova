import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunSchema } from './run.schema.js'

export const ClaimNextRunContract = defineContract({
  operationId: 'celerova.run.claim-next',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/runs/claim-next',
  summary: '领取下一个运行',
  access: workspaceAccess(RUN_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: Type.Object(
    {
      ok: Type.Optional(Type.Boolean()),
      claimed: Type.Optional(Type.Boolean()),
      run: Type.Optional(RunSchema),
      leaseToken: Type.Optional(Type.String()),
    },
    { additionalProperties: true },
  ),
  errors: Errors,
})
