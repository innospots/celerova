import type { ApiRegistry } from '@comlino/service'
import { ListAgentProfilesContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindListAgentProfilesEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, ListAgentProfilesContract, store, ({ query }) => agents.listProfiles(query))
}
