import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { CommentParamsSchema, CommentSchema } from './collaboration.schema.js'

export const DeleteCommentContract = defineContract({
  operationId: 'celerova.collaboration.delete-comment',
  feature: 'collaboration',
  method: 'DELETE',
  path: '/api/v1/tasks/:id/comments/:commentId',
  summary: '删除评论',
  access: workspaceAccess(COLLABORATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: CommentParamsSchema, body: BodySchema },
  response: Type.Object(
    { ok: Type.Boolean(), comment: Type.Optional(CommentSchema) },
    { additionalProperties: true },
  ),
  errors: Errors,
})
