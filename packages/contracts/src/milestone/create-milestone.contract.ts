import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { MILESTONE_RESOURCES } from '../shared/resources.js'
import { MilestoneResponseSchema } from './milestone.schema.js'

export const CreateMilestoneContract = defineContract({
  operationId: 'celerova.milestone.create',
  feature: 'milestone',
  method: 'POST',
  path: '/api/v1/milestones',
  summary: '创建里程碑',
  access: workspaceAccess(MILESTONE_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { body: BodySchema },
  response: MilestoneResponseSchema,
  errors: Errors,
  successStatus: 201,
})
