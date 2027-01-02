import { CreateNavigationContract } from './create-navigation.contract.js'
import { DeleteNavigationContract } from './delete-navigation.contract.js'
import { ListDimensionValuesContract } from './list-dimension-values.contract.js'
import { ListNavigationContract } from './list-navigation.contract.js'
import { UpdateNavigationContract } from './update-navigation.contract.js'

export * from './navigation.schema.js'
export { CreateNavigationContract } from './create-navigation.contract.js'
export { DeleteNavigationContract } from './delete-navigation.contract.js'
export { ListDimensionValuesContract } from './list-dimension-values.contract.js'
export { ListNavigationContract } from './list-navigation.contract.js'
export { UpdateNavigationContract } from './update-navigation.contract.js'

export const NAVIGATION_CONTRACTS = [
  ListNavigationContract,
  CreateNavigationContract,
  UpdateNavigationContract,
  DeleteNavigationContract,
  ListDimensionValuesContract,
] as const
