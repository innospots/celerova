import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { BodySchema, Errors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { CommentSchema, TaskParamsSchema } from './collaboration.schema.js'

export const CreateCommentContract = defineContract({
  operationId: 'celerova.collaboration.create-comment',
  feature: 'collaboration',
  method: 'POST',
  path: '/api/v1/tasks/:id/comments',
  summary: '创建评论',
  access: workspaceAccess(COLLABORATION_RESOURCES.update),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, body: BodySchema },
  response: Type.Object(
    { comment: CommentSchema, wokenRunId: Type.Optional(Type.Union([Type.String(), Type.Null()])) },
    { additionalProperties: true },
  ),
  errors: Errors,
  successStatus: 201,
})
