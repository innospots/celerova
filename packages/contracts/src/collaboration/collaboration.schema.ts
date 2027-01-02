import { Type } from '@sinclair/typebox'

export const CommentSchema = Type.Object({}, { additionalProperties: true })
export const ActivitySchema = Type.Object({}, { additionalProperties: true })
export const RelationSchema = Type.Object({}, { additionalProperties: true })
export const TaskParamsSchema = Type.Object({ id: Type.String({ minLength: 1 }) })
export const CommentParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  commentId: Type.String({ minLength: 1 }),
})
export const RelationParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  relationId: Type.String({ minLength: 1 }),
})
