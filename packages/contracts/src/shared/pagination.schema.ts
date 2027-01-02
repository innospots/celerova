import { Type, type Static } from '@sinclair/typebox'

export const PageMetaSchema = Type.Object({
  total: Type.Integer({ minimum: 0 }),
  limit: Type.Integer({ minimum: 1 }),
  cursor: Type.Union([Type.String(), Type.Null()]),
})

export type PageMeta = Static<typeof PageMetaSchema>

export const PaginationQuerySchema = Type.Object(
  {
    limit: Type.Optional(Type.Integer({ minimum: 1, maximum: 500 })),
    cursor: Type.Optional(Type.String()),
    offset: Type.Optional(Type.Integer({ minimum: 0 })),
  },
  { additionalProperties: true },
)
