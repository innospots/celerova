import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'
import { AgentProfileResponseSchema } from './agent.schema.js'

export const CreateAgentProfileContract = defineContract({
  operationId: 'celerova.agent.create-profile',
  feature: 'agent',
  method: 'POST',
  path: '/api/v1/agent-profiles',
  summary: '创建 Agent 配置',
  access: workspaceAccess(AGENT_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: AgentProfileResponseSchema,
  errors: Errors,
  successStatus: 201,
})
