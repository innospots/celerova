import { Type } from '@sinclair/typebox'

export const MemberSchema = Type.Object({}, { additionalProperties: true })
export const ListMembersResponseSchema = Type.Object(
  { members: Type.Array(MemberSchema) },
  { additionalProperties: true },
)
