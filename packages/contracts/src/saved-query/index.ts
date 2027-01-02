import { CreateSavedQueryContract } from './create-saved-query.contract.js'
import { DeleteSavedQueryContract } from './delete-saved-query.contract.js'
import { ExecuteSavedQueryContract } from './execute-saved-query.contract.js'
import { GetSavedQueryContract } from './get-saved-query.contract.js'
import { ListSavedQueriesContract } from './list-saved-queries.contract.js'
import { UpdateSavedQueryContract } from './update-saved-query.contract.js'

export * from './saved-query.schema.js'
export { CreateSavedQueryContract } from './create-saved-query.contract.js'
export { DeleteSavedQueryContract } from './delete-saved-query.contract.js'
export { ExecuteSavedQueryContract } from './execute-saved-query.contract.js'
export { GetSavedQueryContract } from './get-saved-query.contract.js'
export { ListSavedQueriesContract } from './list-saved-queries.contract.js'
export { UpdateSavedQueryContract } from './update-saved-query.contract.js'

export const SAVED_QUERY_CONTRACTS = [
  ListSavedQueriesContract,
  CreateSavedQueryContract,
  GetSavedQueryContract,
  UpdateSavedQueryContract,
  DeleteSavedQueryContract,
  ExecuteSavedQueryContract,
] as const
