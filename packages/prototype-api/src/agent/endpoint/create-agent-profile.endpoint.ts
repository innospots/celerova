import type { ApiRegistry } from '@comlino/service'
import { CreateAgentProfileContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindCreateAgentProfileEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, CreateAgentProfileContract, store, ({ actorId, body }) =>
    agents.createProfile(actorId, body),
  )
}
