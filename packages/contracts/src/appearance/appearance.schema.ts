import { Type } from '@sinclair/typebox'

export const AppearanceSchema = Type.Object(
  {
    theme: Type.Optional(Type.String()),
    mode: Type.Optional(Type.String()),
    navigation: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    updatedAt: Type.Optional(Type.String()),
  },
  { additionalProperties: true },
)
