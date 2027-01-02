import { AddProjectMemberContract } from './add-project-member.contract.js'
import { CreateProjectContract } from './create-project.contract.js'
import { GetProjectContract } from './get-project.contract.js'
import { ListProjectMembersContract } from './list-project-members.contract.js'
import { ListProjectsContract } from './list-projects.contract.js'
import { UpdateProjectContract } from './update-project.contract.js'

export * from './project.schema.js'
export { AddProjectMemberContract } from './add-project-member.contract.js'
export { CreateProjectContract } from './create-project.contract.js'
export { GetProjectContract } from './get-project.contract.js'
export { ListProjectMembersContract } from './list-project-members.contract.js'
export { ListProjectsContract } from './list-projects.contract.js'
export { UpdateProjectContract } from './update-project.contract.js'

export const PROJECT_CONTRACTS = [
  ListProjectsContract,
  CreateProjectContract,
  GetProjectContract,
  UpdateProjectContract,
  ListProjectMembersContract,
  AddProjectMemberContract,
] as const
