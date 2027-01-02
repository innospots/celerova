import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors, IdParamsSchema } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema } from './milestone.schema.js'

export const AddMilestoneTaskContract = defineContract({
  operationId: 'celerova.milestone.add-task',
  feature: 'milestone',
  method: 'POST',
  path: '/api/v1/milestones/:id/tasks',
  summary: '添加里程碑任务',
  access: workspaceAccess(MILESTONE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: IdParamsSchema, body: BodySchema },
  response: MilestoneResponseSchema,
  errors: Errors,
})
