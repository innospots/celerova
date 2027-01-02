import { Type } from '@sinclair/typebox'

export const ProjectSchema = Type.Object({}, { additionalProperties: true })
export const ProjectMemberSchema = Type.Object({}, { additionalProperties: true })
export const ProjectListResponseSchema = Type.Object(
  { projects: Type.Array(ProjectSchema) },
  { additionalProperties: true },
)
export const ProjectResponseSchema = Type.Object(
  { project: ProjectSchema },
  { additionalProperties: true },
)
export const ProjectMemberListResponseSchema = Type.Object(
  { members: Type.Array(ProjectMemberSchema) },
  { additionalProperties: true },
)
