import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'
import { AgentProfileListResponseSchema } from './agent.schema.js'

export const ListAgentProfilesContract = defineContract({
  operationId: 'celerova.agent.list-profiles',
  feature: 'agent',
  method: 'GET',
  path: '/api/v1/agent-profiles',
  summary: '列出 Agent 配置',
  access: workspaceAccess(AGENT_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: AgentProfileListResponseSchema,
  errors: ReadErrors,
})
