import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { PROJECT_RESOURCES } from '../shared/resources.js'
import { ProjectResponseSchema } from './project.schema.js'

export const GetProjectContract = defineContract({
  operationId: 'celerova.project.get',
  feature: 'project',
  method: 'GET',
  path: '/api/v1/projects/:id',
  summary: '读取项目',
  access: workspaceAccess(PROJECT_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: ProjectResponseSchema,
  errors: ReadErrors,
})
