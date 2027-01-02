import { CommandTaskContract } from './command-task.contract.js'
import { CreateTaskContract } from './create-task.contract.js'
import { DeleteTaskContract } from './delete-task.contract.js'
import { GetTaskContract } from './get-task.contract.js'
import { GetTaskLabelsContract } from './get-task-labels.contract.js'
import { ListTaskChildrenContract } from './list-task-children.contract.js'
import { ListTasksContract } from './list-tasks.contract.js'
import { QueryTasksContract } from './query-tasks.contract.js'
import { ReplaceTaskLabelsContract } from './replace-task-labels.contract.js'
import { SetTaskParentContract } from './set-task-parent.contract.js'
import { UpdateTaskContract } from './update-task.contract.js'

export * from './task.schema.js'
export { CommandTaskContract } from './command-task.contract.js'
export { CreateTaskContract } from './create-task.contract.js'
export { DeleteTaskContract } from './delete-task.contract.js'
export { GetTaskContract } from './get-task.contract.js'
export { GetTaskLabelsContract } from './get-task-labels.contract.js'
export { ListTaskChildrenContract } from './list-task-children.contract.js'
export { ListTasksContract } from './list-tasks.contract.js'
export { QueryTasksContract } from './query-tasks.contract.js'
export { ReplaceTaskLabelsContract } from './replace-task-labels.contract.js'
export { SetTaskParentContract } from './set-task-parent.contract.js'
export { UpdateTaskContract } from './update-task.contract.js'

export const TASK_CONTRACTS = [
  ListTasksContract,
  CreateTaskContract,
  GetTaskContract,
  UpdateTaskContract,
  DeleteTaskContract,
  QueryTasksContract,
  CommandTaskContract,
  ListTaskChildrenContract,
  SetTaskParentContract,
  GetTaskLabelsContract,
  ReplaceTaskLabelsContract,
] as const
