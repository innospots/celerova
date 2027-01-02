import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { PROJECT_RESOURCES } from '../shared/resources.js'
import { ProjectListResponseSchema } from './project.schema.js'

export const ListProjectsContract = defineContract({
  operationId: 'celerova.project.list',
  feature: 'project',
  method: 'GET',
  path: '/api/v1/projects',
  summary: '列出项目',
  access: workspaceAccess(PROJECT_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: ProjectListResponseSchema,
  errors: ReadErrors,
})
