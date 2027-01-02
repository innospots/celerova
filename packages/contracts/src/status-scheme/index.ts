import { GetStatusSchemeContract } from './get-status-scheme.contract.js'
import { UpdateStatusSchemeContract } from './update-status-scheme.contract.js'

export * from './status-scheme.schema.js'
export { GetStatusSchemeContract } from './get-status-scheme.contract.js'
export { UpdateStatusSchemeContract } from './update-status-scheme.contract.js'

export const STATUS_SCHEME_CONTRACTS = [GetStatusSchemeContract, UpdateStatusSchemeContract] as const
