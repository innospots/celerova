import { Type } from '@sinclair/typebox'

export const SavedQuerySchema = Type.Object({}, { additionalProperties: true })
export const SavedQueryListResponseSchema = Type.Object(
  { savedQueries: Type.Array(SavedQuerySchema) },
  { additionalProperties: true },
)
export const SavedQueryResponseSchema = Type.Object(
  { savedQuery: SavedQuerySchema },
  { additionalProperties: true },
)
export const SavedQueryExecutionResponseSchema = Type.Object(
  {
    rows: Type.Array(Type.Record(Type.String(), Type.Unknown())),
    rowCount: Type.Optional(Type.Integer()),
    totals: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    summary: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    groups: Type.Optional(Type.Array(Type.Record(Type.String(), Type.Unknown()))),
  },
  { additionalProperties: true },
)
