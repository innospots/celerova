import type { ApiRegistry } from '@comlino/service'
import { RevokeAgentTokenContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { AgentStore } from '../mock/agent.store.js'

export function bindRevokeAgentTokenEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const agents = new AgentStore(store)
  bindContract(api, RevokeAgentTokenContract, store, ({ params }) =>
    agents.revokeToken(String(params.id)),
  )
}
