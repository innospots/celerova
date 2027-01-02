import { CreateLabelContract } from './create-label.contract.js'
import { ListLabelsContract } from './list-labels.contract.js'
import { UpdateLabelContract } from './update-label.contract.js'

export * from './label.schema.js'
export { CreateLabelContract } from './create-label.contract.js'
export { ListLabelsContract } from './list-labels.contract.js'
export { UpdateLabelContract } from './update-label.contract.js'

export const LABEL_CONTRACTS = [ListLabelsContract, CreateLabelContract, UpdateLabelContract] as const
