import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { PROJECT_RESOURCES } from '../shared/resources.js'
import { ProjectResponseSchema } from './project.schema.js'

export const CreateProjectContract = defineContract({
  operationId: 'celerova.project.create',
  feature: 'project',
  method: 'POST',
  path: '/api/v1/projects',
  summary: '创建项目',
  access: workspaceAccess(PROJECT_RESOURCES.create),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: ProjectResponseSchema,
  errors: Errors,
  successStatus: 201,
})
