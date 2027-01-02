import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'
import { AgentProfileResponseSchema } from './agent.schema.js'

export const GetAgentProfileContract = defineContract({
  operationId: 'celerova.agent.get-profile',
  feature: 'agent',
  method: 'GET',
  path: '/api/v1/agent-profiles/:id',
  summary: '读取 Agent 配置',
  access: workspaceAccess(AGENT_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: AgentProfileResponseSchema,
  errors: ReadErrors,
})
