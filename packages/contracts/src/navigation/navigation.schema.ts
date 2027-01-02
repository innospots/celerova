import { Type } from '@sinclair/typebox'

export const NavigationEntrySchema = Type.Object({}, { additionalProperties: true })
export const NavigationListResponseSchema = Type.Object(
  { entries: Type.Array(NavigationEntrySchema) },
  { additionalProperties: true },
)
export const NavigationResponseSchema = Type.Object(
  { entry: NavigationEntrySchema },
  { additionalProperties: true },
)
export const DimensionValuesResponseSchema = Type.Object(
  {
    fieldId: Type.String(),
    groups: Type.Array(Type.Record(Type.String(), Type.Unknown())),
    rowCount: Type.Integer(),
    values: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
  },
  { additionalProperties: true },
)
