import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { REVIEW_RESOURCES } from '../shared/resources.js'
import { ReviewSchema, ReviewTaskParamsSchema } from './review.schema.js'

export const ListReviewsContract = defineContract({
  operationId: 'celerova.review.list-reviews',
  feature: 'review',
  method: 'GET',
  path: '/api/v1/tasks/:id/reviews',
  summary: '列出审核',
  access: workspaceAccess(REVIEW_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: ReviewTaskParamsSchema, query: QuerySchema },
  response: Type.Object({ reviews: Type.Array(ReviewSchema) }, { additionalProperties: true }),
  errors: ReadErrors,
})
