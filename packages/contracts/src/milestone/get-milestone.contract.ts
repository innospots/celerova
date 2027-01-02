import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { IdParamsSchema, QuerySchema, ReadErrors } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema } from './milestone.schema.js'

export const GetMilestoneContract = defineContract({
  operationId: 'celerova.milestone.get',
  feature: 'milestone',
  method: 'GET',
  path: '/api/v1/milestones/:id',
  summary: '读取里程碑',
  access: workspaceAccess(MILESTONE_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, query: QuerySchema },
  response: MilestoneResponseSchema,
  errors: ReadErrors,
})
