import { Type } from '@sinclair/typebox'

export const FieldSchema = Type.Object({}, { additionalProperties: true })
export const FieldBindingSchema = Type.Object({}, { additionalProperties: true })
export const FieldListResponseSchema = Type.Object(
  { fields: Type.Array(FieldSchema) },
  { additionalProperties: true },
)
export const FieldResponseSchema = Type.Object(
  { field: FieldSchema },
  { additionalProperties: true },
)
export const TaskTypeFieldsResponseSchema = Type.Object(
  {
    typeId: Type.String(),
    bindings: Type.Array(FieldBindingSchema),
    fields: Type.Optional(Type.Array(FieldSchema)),
  },
  { additionalProperties: true },
)
export const TypeParamsSchema = Type.Object({ typeId: Type.String({ minLength: 1 }) })
