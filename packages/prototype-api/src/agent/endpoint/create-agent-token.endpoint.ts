import type { ApiRegistry } from '@comlino/service'
import { CreateAgentTokenContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindCreateAgentTokenEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, CreateAgentTokenContract, store, ({ params, body }) =>
    agents.createToken(String(params.id), body),
  )
}
