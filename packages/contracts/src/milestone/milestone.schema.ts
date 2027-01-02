import { Type } from '@sinclair/typebox'

export const MilestoneSchema = Type.Object({}, { additionalProperties: true })
export const MilestoneTaskLinkSchema = Type.Object({}, { additionalProperties: true })
export const MilestoneListResponseSchema = Type.Object(
  { milestones: Type.Array(MilestoneSchema) },
  { additionalProperties: true },
)
export const MilestoneResponseSchema = Type.Object(
  { milestone: MilestoneSchema },
  { additionalProperties: true },
)
export const MilestoneTaskParamsSchema = Type.Object({
  id: Type.String({ minLength: 1 }),
  taskId: Type.String({ minLength: 1 }),
})
export const MilestoneTasksResponseSchema = Type.Object(
  { tasks: Type.Array(MilestoneTaskLinkSchema) },
  { additionalProperties: true },
)
