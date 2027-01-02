import { Type } from '@sinclair/typebox'

export const StatusSchemeSchema = Type.Object(
  {
    version: Type.Integer({ minimum: 0 }),
    defaultStatus: Type.String(),
    statuses: Type.Array(Type.Record(Type.String(), Type.Unknown())),
    transitions: Type.Array(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: true },
)
