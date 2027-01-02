import { Type } from '@sinclair/typebox'

export const CapabilitySchema = Type.Object(
  {
    apiVersion: Type.Optional(Type.String()),
    platform: Type.Optional(Type.String()),
    features: Type.Optional(Type.Record(Type.String(), Type.Boolean())),
    agentRun: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    caller: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: true },
)
