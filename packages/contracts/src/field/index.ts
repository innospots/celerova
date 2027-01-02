import { CreateFieldContract } from './create-field.contract.js'
import { GetFieldContract } from './get-field.contract.js'
import { GetTaskTypeFieldsContract } from './get-task-type-fields.contract.js'
import { ListFieldsContract } from './list-fields.contract.js'
import { UpdateFieldContract } from './update-field.contract.js'
import { UpdateTaskTypeFieldsContract } from './update-task-type-fields.contract.js'

export * from './field.schema.js'
export { CreateFieldContract } from './create-field.contract.js'
export { GetFieldContract } from './get-field.contract.js'
export { GetTaskTypeFieldsContract } from './get-task-type-fields.contract.js'
export { ListFieldsContract } from './list-fields.contract.js'
export { UpdateFieldContract } from './update-field.contract.js'
export { UpdateTaskTypeFieldsContract } from './update-task-type-fields.contract.js'

export const FIELD_CONTRACTS = [
  ListFieldsContract,
  CreateFieldContract,
  GetFieldContract,
  UpdateFieldContract,
  GetTaskTypeFieldsContract,
  UpdateTaskTypeFieldsContract,
] as const
