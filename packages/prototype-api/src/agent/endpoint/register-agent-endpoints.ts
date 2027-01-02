import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateAgentProfileEndpoint } from './create-agent-profile.endpoint.js'
import { bindCreateAgentTokenEndpoint } from './create-agent-token.endpoint.js'
import { bindGetAgentProfileEndpoint } from './get-agent-profile.endpoint.js'
import { bindListAgentProfilesEndpoint } from './list-agent-profiles.endpoint.js'
import { bindListAgentTokensEndpoint } from './list-agent-tokens.endpoint.js'
import { bindRevokeAgentTokenEndpoint } from './revoke-agent-token.endpoint.js'
import { bindUpdateAgentProfileEndpoint } from './update-agent-profile.endpoint.js'

export function registerAgentEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListAgentProfilesEndpoint(api, store)
  bindCreateAgentProfileEndpoint(api, store)
  bindGetAgentProfileEndpoint(api, store)
  bindUpdateAgentProfileEndpoint(api, store)
  bindListAgentTokensEndpoint(api, store)
  bindCreateAgentTokenEndpoint(api, store)
  bindRevokeAgentTokenEndpoint(api, store)
}
