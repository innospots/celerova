import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { REVIEW_RESOURCES } from '../shared/resources.js'
import { ArtifactSchema, ReviewTaskParamsSchema } from './review.schema.js'

export const ListArtifactsContract = defineContract({
  operationId: 'celerova.review.list-artifacts',
  feature: 'review',
  method: 'GET',
  path: '/api/v1/tasks/:id/artifacts',
  summary: '列出交付物',
  access: workspaceAccess(REVIEW_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: ReviewTaskParamsSchema, query: QuerySchema },
  response: Type.Object({ artifacts: Type.Array(ArtifactSchema) }, { additionalProperties: true }),
  errors: ReadErrors,
})
