import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema } from './milestone.schema.js'

export const DeleteMilestoneContract = defineContract({
  operationId: 'celerova.milestone.delete',
  feature: 'milestone',
  method: 'DELETE',
  path: '/api/v1/milestones/:id',
  summary: '归档里程碑',
  access: workspaceAccess(MILESTONE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: MilestoneResponseSchema,
  errors: Errors,
})
