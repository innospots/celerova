export type MetaFieldValueShape = string | number | boolean | string[]

export function coerceFieldValue(value: unknown): MetaFieldValueShape | undefined {
  if (value === undefined || value === null) return undefined
  if (Array.isArray(value)) return value.map(String)
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value
  }
  return String(value)
}
