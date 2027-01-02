import { Type } from '@sinclair/typebox'

export const ReviewSchema = Type.Object({}, { additionalProperties: true })
export const ArtifactSchema = Type.Object({}, { additionalProperties: true })
export const ReviewTaskParamsSchema = Type.Object({ id: Type.String({ minLength: 1 }) })
export const ReviewParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  reviewId: Type.String({ minLength: 1 }),
})
export const ReviewResponseSchema = Type.Object(
  { review: ReviewSchema, task: Type.Optional(Type.Record(Type.String(), Type.Unknown())) },
  { additionalProperties: true },
)
export const ArtifactResponseSchema = Type.Object(
  { artifact: ArtifactSchema, task: Type.Optional(Type.Record(Type.String(), Type.Unknown())) },
  { additionalProperties: true },
)
