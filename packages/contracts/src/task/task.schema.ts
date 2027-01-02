import { Type } from '@sinclair/typebox'

export const TaskSchema = Type.Object({}, { additionalProperties: true })
export const TaskResponseSchema = Type.Object(
  { task: TaskSchema },
  { additionalProperties: true },
)
export const TaskQueryResponseSchema = Type.Object(
  {
    rows: Type.Array(TaskSchema),
    rowCount: Type.Optional(Type.Integer()),
    totals: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    summary: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    groups: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
  },
  { additionalProperties: true },
)
export const TaskLabelsResponseSchema = Type.Object(
  {
    labels: Type.Array(Type.Record(Type.String(), Type.Unknown())),
    labelIds: Type.Array(Type.String()),
    task: Type.Optional(TaskSchema),
  },
  { additionalProperties: true },
)
