import { Type } from '@sinclair/typebox'
import { ApiErrorCodes } from './errors.schema.js'

export const QuerySchema = Type.Object({}, { additionalProperties: true })
export const BodySchema = Type.Record(Type.String(), Type.Unknown())
export const EntitySchema = Type.Object({}, { additionalProperties: true })
export const OkSchema = Type.Object({ ok: Type.Boolean() }, { additionalProperties: true })
export const IdParamsSchema = Type.Object({ id: Type.String({ minLength: 1 }) })
export const Errors = [
  ApiErrorCodes.validation,
  ApiErrorCodes.notFound,
  ApiErrorCodes.conflict,
  ApiErrorCodes.forbidden,
] as const
export const ReadErrors = [ApiErrorCodes.notFound, ApiErrorCodes.forbidden] as const
