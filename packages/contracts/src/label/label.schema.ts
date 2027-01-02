import { Type } from '@sinclair/typebox'

export const LabelSchema = Type.Object({}, { additionalProperties: true })
export const LabelListResponseSchema = Type.Object(
  { labels: Type.Array(LabelSchema) },
  { additionalProperties: true },
)
export const LabelResponseSchema = Type.Object(
  { label: LabelSchema },
  { additionalProperties: true },
)
