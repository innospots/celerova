import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { PROJECT_RESOURCES } from '../shared/resources.js'
import { ProjectMemberListResponseSchema } from './project.schema.js'

export const ListProjectMembersContract = defineContract({
  operationId: 'celerova.project.list-members',
  feature: 'project',
  method: 'GET',
  path: '/api/v1/projects/:id/members',
  summary: '列出项目成员',
  access: workspaceAccess(PROJECT_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: ProjectMemberListResponseSchema,
  errors: ReadErrors,
})
