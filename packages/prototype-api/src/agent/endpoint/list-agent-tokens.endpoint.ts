import type { ApiRegistry } from '@comlino/service'
import { ListAgentTokensContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindListAgentTokensEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, ListAgentTokensContract, store, ({ params }) =>
    agents.listTokens(String(params.id)),
  )
}
