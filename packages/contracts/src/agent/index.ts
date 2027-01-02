import { CreateAgentProfileContract } from './create-agent-profile.contract.js'
import { CreateAgentTokenContract } from './create-agent-token.contract.js'
import { GetAgentProfileContract } from './get-agent-profile.contract.js'
import { ListAgentProfilesContract } from './list-agent-profiles.contract.js'
import { ListAgentTokensContract } from './list-agent-tokens.contract.js'
import { RevokeAgentTokenContract } from './revoke-agent-token.contract.js'
import { UpdateAgentProfileContract } from './update-agent-profile.contract.js'

export * from './agent.schema.js'
export { CreateAgentProfileContract } from './create-agent-profile.contract.js'
export { CreateAgentTokenContract } from './create-agent-token.contract.js'
export { GetAgentProfileContract } from './get-agent-profile.contract.js'
export { ListAgentProfilesContract } from './list-agent-profiles.contract.js'
export { ListAgentTokensContract } from './list-agent-tokens.contract.js'
export { RevokeAgentTokenContract } from './revoke-agent-token.contract.js'
export { UpdateAgentProfileContract } from './update-agent-profile.contract.js'

export const AGENT_CONTRACTS = [
  ListAgentProfilesContract,
  CreateAgentProfileContract,
  GetAgentProfileContract,
  UpdateAgentProfileContract,
  ListAgentTokensContract,
  CreateAgentTokenContract,
  RevokeAgentTokenContract,
] as const
