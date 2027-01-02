import {
  BusinessCodes,
  BusinessError,
  CommonCodes,
  ConflictError,
  NotFoundError,
  ResourceCodes,
  ValidationError,
} from '@comlino/base'

export function notFound(message = '资源不存在'): never {
  throw new NotFoundError(ResourceCodes.NOT_FOUND, { message })
}

export function conflict(message = '数据版本冲突'): never {
  throw new ConflictError(ResourceCodes.CONFLICT, { reason: message })
}

export function invalid(field: string, message: string): never {
  throw new ValidationError([{ field, code: 'INVALID', message }], CommonCodes.INVALID_ARGUMENT)
}

export function reject(field: string, reason: string, message: string): never {
  throw new ValidationError([{ field, code: reason, message }], CommonCodes.INVALID_ARGUMENT)
}

export function guardRejected(message: string): never {
  throw new BusinessError(BusinessCodes.RULE_VIOLATION, { reason: message, message })
}

export function requireString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') invalid(field, `${field} 不能为空`)
  return value.trim()
}

export function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function requireObject(value: unknown, field: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(field, `${field} 必须是对象`)
  return value as Record<string, unknown>
}

export function assertExpectedVersion(row: Record<string, any>, body: Record<string, unknown>): void {
  const expected = body.expectedVersion
  if (expected !== undefined && Number(expected) !== Number(row.version)) {
    conflict('expectedVersion 与当前版本不一致')
  }
}
