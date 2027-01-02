import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { REVIEW_RESOURCES } from '../shared/resources.js'
import { ReviewParamsSchema, ReviewResponseSchema } from './review.schema.js'

export const UpdateReviewContract = defineContract({
  operationId: 'celerova.review.update-review',
  feature: 'review',
  method: 'PATCH',
  path: '/api/v1/tasks/:id/reviews/:reviewId',
  summary: '更新审核',
  access: workspaceAccess(REVIEW_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: ReviewParamsSchema, body: BodySchema },
  response: ReviewResponseSchema,
  errors: Errors,
})
