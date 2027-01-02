import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema, MilestoneTaskParamsSchema } from './milestone.schema.js'

export const UpdateMilestoneTaskContract = defineContract({
  operationId: 'celerova.milestone.update-task',
  feature: 'milestone',
  method: 'PATCH',
  path: '/api/v1/milestones/:id/tasks/:taskId',
  summary: '更新里程碑任务关联',
  access: workspaceAccess(MILESTONE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: MilestoneTaskParamsSchema, body: BodySchema },
  response: MilestoneResponseSchema,
  errors: Errors,
})
