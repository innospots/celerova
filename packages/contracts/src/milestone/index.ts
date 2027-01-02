import { AddMilestoneTaskContract } from './add-milestone-task.contract.js'
import { CreateMilestoneContract } from './create-milestone.contract.js'
import { DeleteMilestoneContract } from './delete-milestone.contract.js'
import { GetMilestoneContract } from './get-milestone.contract.js'
import { ListMilestoneTasksContract } from './list-milestone-tasks.contract.js'
import { ListMilestonesContract } from './list-milestones.contract.js'
import { RemoveMilestoneTaskContract } from './remove-milestone-task.contract.js'
import { UpdateMilestoneTaskContract } from './update-milestone-task.contract.js'
import { UpdateMilestoneContract } from './update-milestone.contract.js'

export * from './milestone.schema.js'
export { AddMilestoneTaskContract } from './add-milestone-task.contract.js'
export { CreateMilestoneContract } from './create-milestone.contract.js'
export { DeleteMilestoneContract } from './delete-milestone.contract.js'
export { GetMilestoneContract } from './get-milestone.contract.js'
export { ListMilestoneTasksContract } from './list-milestone-tasks.contract.js'
export { ListMilestonesContract } from './list-milestones.contract.js'
export { RemoveMilestoneTaskContract } from './remove-milestone-task.contract.js'
export { UpdateMilestoneTaskContract } from './update-milestone-task.contract.js'
export { UpdateMilestoneContract } from './update-milestone.contract.js'

export const MILESTONE_CONTRACTS = [
  ListMilestonesContract,
  CreateMilestoneContract,
  GetMilestoneContract,
  UpdateMilestoneContract,
  DeleteMilestoneContract,
  ListMilestoneTasksContract,
  AddMilestoneTaskContract,
  UpdateMilestoneTaskContract,
  RemoveMilestoneTaskContract,
] as const
