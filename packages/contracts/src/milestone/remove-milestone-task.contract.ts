import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema, MilestoneTaskParamsSchema } from './milestone.schema.js'

export const RemoveMilestoneTaskContract = defineContract({
  operationId: 'celerova.milestone.remove-task',
  feature: 'milestone',
  method: 'DELETE',
  path: '/api/v1/milestones/:id/tasks/:taskId',
  summary: '移除里程碑任务',
  access: workspaceAccess(MILESTONE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: MilestoneTaskParamsSchema, body: BodySchema },
  response: MilestoneResponseSchema,
  errors: Errors,
})
