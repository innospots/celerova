import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { REVIEW_RESOURCES } from '../shared/resources.js'
import { ReviewResponseSchema, ReviewTaskParamsSchema } from './review.schema.js'

export const CreateReviewContract = defineContract({
  operationId: 'celerova.review.create-review',
  feature: 'review',
  method: 'POST',
  path: '/api/v1/tasks/:id/reviews',
  summary: '创建审核',
  access: workspaceAccess(REVIEW_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: ReviewTaskParamsSchema, body: BodySchema },
  response: ReviewResponseSchema,
  errors: Errors,
  successStatus: 201,
})
