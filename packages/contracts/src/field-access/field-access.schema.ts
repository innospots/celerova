import { Type } from '@sinclair/typebox'

export const FieldAccessSchema = Type.Object(
  {
    version: Type.Integer({ minimum: 0 }),
    rules: Type.Record(Type.String(), Type.Record(Type.String(), Type.Record(Type.String(), Type.Unknown()))),
  },
  { additionalProperties: true },
)
