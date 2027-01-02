import { Type } from '@sinclair/typebox'

export const RunSchema = Type.Object({}, { additionalProperties: true })
export const RunEventSchema = Type.Object({}, { additionalProperties: true })
export const RunListResponseSchema = Type.Object(
  {
    runs: Type.Optional(Type.Array(RunSchema)),
    profiles: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
    summary: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: true },
)
export const RunResponseSchema = Type.Object(
  { run: RunSchema },
  { additionalProperties: true },
)
export const RunTaskParamsSchema = Type.Object({ id: Type.String({ minLength: 1 }) })
