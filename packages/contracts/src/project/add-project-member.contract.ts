import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema, OkSchema } from '../shared/schemas.js'
import { PROJECT_RESOURCES } from '../shared/resources.js'

export const AddProjectMemberContract = defineContract({
  operationId: 'celerova.project.add-member',
  feature: 'project',
  method: 'POST',
  path: '/api/v1/projects/:id/members',
  summary: '添加项目成员',
  access: workspaceAccess(PROJECT_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: OkSchema,
  errors: Errors,
})
