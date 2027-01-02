import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { PROJECT_RESOURCES } from '../shared/resources.js'
import { ProjectResponseSchema } from './project.schema.js'

export const UpdateProjectContract = defineContract({
  operationId: 'celerova.project.update',
  feature: 'project',
  method: 'PATCH',
  path: '/api/v1/projects/:id',
  summary: '更新项目',
  access: workspaceAccess(PROJECT_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: ProjectResponseSchema,
  errors: Errors,
})
