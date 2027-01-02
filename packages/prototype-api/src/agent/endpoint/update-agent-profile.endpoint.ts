import type { ApiRegistry } from '@comlino/service'
import { UpdateAgentProfileContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindUpdateAgentProfileEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, UpdateAgentProfileContract, store, ({ params, body }) =>
    agents.updateProfile(String(params.id), body),
  )
}
