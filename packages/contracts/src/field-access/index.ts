import { GetFieldAccessContract } from './get-field-access.contract.js'
import { UpdateFieldAccessContract } from './update-field-access.contract.js'

export * from './field-access.schema.js'
export { GetFieldAccessContract } from './get-field-access.contract.js'
export { UpdateFieldAccessContract } from './update-field-access.contract.js'

export const FIELD_ACCESS_CONTRACTS = [GetFieldAccessContract, UpdateFieldAccessContract] as const
