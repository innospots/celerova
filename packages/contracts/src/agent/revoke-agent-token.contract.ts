import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'

export const RevokeAgentTokenContract = defineContract({
  operationId: 'celerova.agent.revoke-token',
  feature: 'agent',
  method: 'DELETE',
  path: '/api/v1/bot-tokens/:id',
  summary: '注销 Agent 令牌',
  access: workspaceAccess(AGENT_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: Type.Object({ ok: Type.Optional(Type.Boolean()) }, { additionalProperties: true }),
  errors: Errors,
})
