import { Type } from '@sinclair/typebox'

export const AgentProfileSchema = Type.Object({}, { additionalProperties: true })
export const AgentTokenSchema = Type.Object({}, { additionalProperties: true })
export const AgentProfileListResponseSchema = Type.Object(
  { profiles: Type.Array(AgentProfileSchema) },
  { additionalProperties: true },
)
export const AgentProfileResponseSchema = Type.Object(
  { profile: AgentProfileSchema },
  { additionalProperties: true },
)
export const AgentTokenListResponseSchema = Type.Object(
  { tokens: Type.Array(AgentTokenSchema) },
  { additionalProperties: true },
)
