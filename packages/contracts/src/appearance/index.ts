import { GetAppearanceContract } from './get-appearance.contract.js'
import { UpdateAppearanceContract } from './update-appearance.contract.js'

export * from './appearance.schema.js'
export { GetAppearanceContract } from './get-appearance.contract.js'
export { UpdateAppearanceContract } from './update-appearance.contract.js'

export const APPEARANCE_CONTRACTS = [GetAppearanceContract, UpdateAppearanceContract] as const
