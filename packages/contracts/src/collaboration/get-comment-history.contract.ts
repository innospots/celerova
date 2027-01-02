import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { CommentParamsSchema } from './collaboration.schema.js'

export const GetCommentHistoryContract = defineContract({
  operationId: 'celerova.collaboration.get-comment-history',
  feature: 'collaboration',
  method: 'GET',
  path: '/api/v1/tasks/:id/comments/:commentId/history',
  summary: '读取评论历史',
  access: workspaceAccess(COLLABORATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: CommentParamsSchema, query: QuerySchema },
  response: Type.Object(
    { revisions: Type.Array(Type.Record(Type.String(), Type.Unknown())) },
    { additionalProperties: true },
  ),
  errors: ReadErrors,
})
