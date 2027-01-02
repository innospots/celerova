import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneListResponseSchema } from './milestone.schema.js'

export const ListMilestonesContract = defineContract({
  operationId: 'celerova.milestone.list',
  feature: 'milestone',
  method: 'GET',
  path: '/api/v1/milestones',
  summary: '列出里程碑',
  access: workspaceAccess(MILESTONE_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { query: QuerySchema },
  response: MilestoneListResponseSchema,
  errors: ReadErrors,
})
