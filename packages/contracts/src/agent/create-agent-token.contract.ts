import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'
import { AgentTokenSchema } from './agent.schema.js'

export const CreateAgentTokenContract = defineContract({
  operationId: 'celerova.agent.create-token',
  feature: 'agent',
  method: 'POST',
  path: '/api/v1/agent-profiles/:id/tokens',
  summary: '创建 Agent 令牌',
  access: workspaceAccess(AGENT_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: Type.Object(
    {
      token: Type.Optional(AgentTokenSchema),
      tokenValue: Type.Optional(Type.String()),
    },
    { additionalProperties: true },
  ),
  errors: Errors,
  successStatus: 201,
  exposeSecretFields: ['tokenValue', 'secret', 'token'],
})
