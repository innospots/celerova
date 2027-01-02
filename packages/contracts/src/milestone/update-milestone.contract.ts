import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema } from './milestone.schema.js'

export const UpdateMilestoneContract = defineContract({
  operationId: 'celerova.milestone.update',
  feature: 'milestone',
  method: 'PATCH',
  path: '/api/v1/milestones/:id',
  summary: '更新里程碑',
  access: workspaceAccess(MILESTONE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: MilestoneResponseSchema,
  errors: Errors,
})
