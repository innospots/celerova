import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'
import { AgentProfileResponseSchema } from './agent.schema.js'

export const UpdateAgentProfileContract = defineContract({
  operationId: 'celerova.agent.update-profile',
  feature: 'agent',
  method: 'PATCH',
  path: '/api/v1/agent-profiles/:id',
  summary: '更新 Agent 配置',
  access: workspaceAccess(AGENT_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: AgentProfileResponseSchema,
  errors: Errors,
})
