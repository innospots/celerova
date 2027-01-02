import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import { asRecord } from '../../shared/domain.js'
import { invalid } from '../../shared/errors.js'

const ROLES = ['admin', 'member', 'viewer'] as const
const ACCESS_LEVELS = new Set(['hidden', 'read', 'write'])

interface FieldAccessRule {
  fieldId: string
  role: (typeof ROLES)[number]
  access: 'hidden' | 'read' | 'write'
}

function toRuleMap(rules: FieldAccessRule[]): Record<string, Record<string, Record<string, unknown>>> {
  const output: Record<string, Record<string, Record<string, unknown>>> = {}
  for (const rule of rules) {
    output[rule.fieldId] ??= {}
    output[rule.fieldId]![rule.role] = { access: rule.access }
  }
  return output
}

function normalizeRules(input: unknown): FieldAccessRule[] {
  const rules: FieldAccessRule[] = []
  if (Array.isArray(input)) {
    for (const raw of input) {
      const item = asRecord(raw)
      const fieldId = String(item.fieldId ?? '')
      const role = String(item.role ?? '')
      const access = String(item.access ?? '')
      if (!fieldId || !ROLES.includes(role as (typeof ROLES)[number]) || !ACCESS_LEVELS.has(access)) {
        invalid('rules', '字段权限规则不合法')
      }
      rules.push({
        fieldId,
        role: role as FieldAccessRule['role'],
        access: access as FieldAccessRule['access'],
      })
    }
    return rules
  }
  const record = asRecord(input)
  for (const [fieldId, rawRoles] of Object.entries(record)) {
    const roles = asRecord(rawRoles)
    for (const [role, rawRule] of Object.entries(roles)) {
      if (!ROLES.includes(role as (typeof ROLES)[number])) {
        invalid('rules', `未知角色：${role}`)
      }
      const access =
        typeof rawRule === 'string'
          ? rawRule
          : String(asRecord(rawRule).access ?? 'hidden')
      if (!ACCESS_LEVELS.has(access)) invalid('rules', `权限级别不合法：${access}`)
      rules.push({
        fieldId,
        role: role as FieldAccessRule['role'],
        access: access as FieldAccessRule['access'],
      })
    }
  }
  return rules
}

export class FieldAccessStore {
  constructor(private readonly store: PrototypeStore) {}

  get(): Record<string, unknown> {
    return {
      version: Number(this.store.config.fieldAccessVersion ?? 1),
      rules: toRuleMap(this.store.config.fieldAccess),
      matrix: this.store.config.fieldAccess.map((rule) => ({ ...rule })),
      roles: [...ROLES],
    }
  }

  update(body: Record<string, unknown>): Record<string, unknown> {
    if (
      'expectedVersion' in body &&
      Number(body.expectedVersion) !== Number(this.store.config.fieldAccessVersion ?? 1)
    ) {
      invalid('expectedVersion', '字段权限版本冲突')
    }
    const raw = body.rules ?? body.matrix
    const rules = normalizeRules(raw)
    const seen = new Set<string>()
    for (const rule of rules) {
      if (!findById(this.store.db.field_def, rule.fieldId)) {
        invalid('rules', `字段不存在：${rule.fieldId}`)
      }
      const key = `${rule.fieldId}:${rule.role}`
      if (seen.has(key)) invalid('rules', `字段权限重复：${key}`)
      seen.add(key)
    }
    this.store.config.fieldAccess = rules
    this.store.config.fieldAccessVersion = Number(this.store.config.fieldAccessVersion ?? 1) + 1
    return this.get()
  }

  effectiveAccess(fieldId: string, role: string): 'hidden' | 'read' | 'write' {
    return (
      this.store.config.fieldAccess.find(
        (rule) => rule.fieldId === fieldId && rule.role === role,
      )?.access ?? 'hidden'
    )
  }
}
