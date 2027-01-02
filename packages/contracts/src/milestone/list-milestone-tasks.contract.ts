import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneTasksResponseSchema } from './milestone.schema.js'

export const ListMilestoneTasksContract = defineContract({
  operationId: 'celerova.milestone.list-tasks',
  feature: 'milestone',
  method: 'GET',
  path: '/api/v1/milestones/:id/tasks',
  summary: '列出里程碑任务',
  access: workspaceAccess(MILESTONE_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: MilestoneTasksResponseSchema,
  errors: ReadErrors,
})
