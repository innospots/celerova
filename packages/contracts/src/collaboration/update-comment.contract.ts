import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { CommentParamsSchema, CommentSchema } from './collaboration.schema.js'

export const UpdateCommentContract = defineContract({
  operationId: 'celerova.collaboration.update-comment',
  feature: 'collaboration',
  method: 'PATCH',
  path: '/api/v1/tasks/:id/comments/:commentId',
  summary: '更新评论',
  access: workspaceAccess(COLLABORATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: CommentParamsSchema, body: BodySchema },
  response: Type.Object({ comment: CommentSchema }, { additionalProperties: true }),
  errors: Errors,
})
