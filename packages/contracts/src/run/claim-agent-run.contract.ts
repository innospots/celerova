import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { RUN_RESOURCES } from '../shared/resources.js'
import { RunSchema } from './run.schema.js'

export const ClaimAgentRunContract = defineContract({
  operationId: 'celerova.run.claim-agent-run',
  feature: 'run',
  method: 'POST',
  path: '/api/v1/agent/runs/claim',
  summary: 'Agent 领取运行',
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
