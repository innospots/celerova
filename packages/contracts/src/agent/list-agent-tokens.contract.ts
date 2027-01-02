import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { AGENT_RESOURCES } from '../shared/resources.js'
import { AgentTokenListResponseSchema } from './agent.schema.js'

export const ListAgentTokensContract = defineContract({
  operationId: 'celerova.agent.list-tokens',
  feature: 'agent',
  method: 'GET',
  path: '/api/v1/agent-profiles/:id/tokens',
  summary: '列出 Agent 令牌',
  access: workspaceAccess(AGENT_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: AgentTokenListResponseSchema,
  errors: ReadErrors,
})
