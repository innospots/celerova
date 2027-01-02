import type { ApiRegistry } from '@comlino/service'
import { GetAgentProfileContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindGetAgentProfileEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, GetAgentProfileContract, store, ({ params }) =>
    agents.getProfile(String(params.id)),
  )
}
