import { Type } from '@sinclair/typebox'

export const WorkspaceSchema = Type.Object({}, { additionalProperties: true })
export const PlanPreviewRequestSchema = Type.Object(
  {
    message: Type.Optional(Type.String()),
    projectId: Type.Optional(Type.Union([Type.String(), Type.Null()])),
    stream: Type.Optional(Type.Boolean()),
    model: Type.Optional(Type.String()),
    contexts: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
  },
  { additionalProperties: true },
)
export const PlanPreviewSchema = Type.Object({}, { additionalProperties: true })
