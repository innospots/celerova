import { Type, type Static } from '@sinclair/typebox'

export const ApiErrorCodes = {
  validation: 'VALIDATION_FAILED',
  notFound: 'RESOURCE_NOT_FOUND',
  conflict: 'RESOURCE_CONFLICT',
  forbidden: 'AUTH_FORBIDDEN',
  unavailable: 'SERVICE_UNAVAILABLE',
} as const

export const ApiErrorCodeSchema = Type.Union([
  Type.Literal(ApiErrorCodes.validation),
  Type.Literal(ApiErrorCodes.notFound),
  Type.Literal(ApiErrorCodes.conflict),
  Type.Literal(ApiErrorCodes.forbidden),
  Type.Literal(ApiErrorCodes.unavailable),
])

export type ApiErrorCode = Static<typeof ApiErrorCodeSchema>

export const ApiErrorDetailSchema = Type.Object({
  field: Type.Optional(Type.String()),
  code: Type.Optional(Type.String()),
  message: Type.Optional(Type.String()),
})

export const ApiErrorSchema = Type.Object({
  success: Type.Literal(false),
  code: ApiErrorCodeSchema,
  data: Type.Object({
    reason: Type.Optional(Type.String()),
    details: Type.Optional(Type.Array(ApiErrorDetailSchema)),
  }),
  message: Type.Optional(Type.String()),
  requestId: Type.Optional(Type.String()),
})

export type ApiError = Static<typeof ApiErrorSchema>
