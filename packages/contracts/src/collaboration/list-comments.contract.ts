import { Type } from '@sinclair/typebox'
import { defineContract, WORKSPACE_SCOPE, workspaceAccess } from '../shared/contract.js'
import { QuerySchema, ReadErrors } from '../shared/schemas.js'
import { COLLABORATION_RESOURCES } from '../shared/resources.js'
import { CommentSchema, TaskParamsSchema } from './collaboration.schema.js'

export const ListCommentsContract = defineContract({
  operationId: 'celerova.collaboration.list-comments',
  feature: 'collaboration',
  method: 'GET',
  path: '/api/v1/tasks/:id/comments',
  summary: '列出评论',
  access: workspaceAccess(COLLABORATION_RESOURCES.view),
  dataScope: WORKSPACE_SCOPE,
  request: { params: TaskParamsSchema, query: QuerySchema },
  response: Type.Object({ comments: Type.Array(CommentSchema) }, { additionalProperties: true }),
  errors: ReadErrors,
})
