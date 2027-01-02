import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { REVIEW_RESOURCES } from '../shared/resources.js'
import { ArtifactResponseSchema, ReviewTaskParamsSchema } from './review.schema.js'

export const CreateArtifactContract = defineContract({
  operationId: 'celerova.review.create-artifact',
  feature: 'review',
  method: 'POST',
  path: '/api/v1/tasks/:id/artifacts',
  summary: '创建交付物',
  access: workspaceAccess(REVIEW_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: ReviewTaskParamsSchema, body: BodySchema },
  response: ArtifactResponseSchema,
  errors: Errors,
  successStatus: 201,
})
