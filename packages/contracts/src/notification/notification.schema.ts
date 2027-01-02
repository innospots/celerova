import { Type } from '@sinclair/typebox'

export const NotificationSchema = Type.Object({}, { additionalProperties: true })
export const NotificationListResponseSchema = Type.Object(
  {
    notifications: Type.Array(NotificationSchema),
    counts: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  },
  { additionalProperties: true },
)
export const NotificationPreferencesSchema = Type.Record(Type.String(), Type.Boolean())
