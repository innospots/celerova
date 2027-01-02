import { createPrototypeState, type PrototypeConfig, type PrototypeDatabase, type Row } from './prototype-state.js'
import { conflict, notFound } from './errors.js'

const FIXED_PRINCIPAL_ALIASES: Record<string, string> = {
  admin: 'u-1',
  '演示管理员': 'u-1',
  '原型管理员': 'u-1',
  demo: 'u-demo-1',
  'Demo User': 'u-demo-1',
  viewer: 'u-other',
  '受限查看者': 'u-other',
  'Demo Teammate': 'u-other',
}

export class PrototypeStore {
  readonly db: PrototypeDatabase
  readonly config: PrototypeConfig
  private sequence = 0
  private clock = 0
  private readonly idempotency = new Map<string, { fingerprint: string; result: unknown }>()

  constructor() {
    const initial = createPrototypeState()
    this.db = initial.db
    this.config = initial.config
    this.clock = 0
  }

  nextSequence(): number {
    this.sequence += 1
    return this.sequence
  }

  now(): string {
    const base = Date.parse('2027-01-02T01:00:00.000Z')
    this.clock += 1
    return new Date(base + this.clock * 1000).toISOString()
  }

  resolvePrincipal(principal: { id: string; displayName?: string }): string {
    const displayName = principal.displayName?.trim()
    if (displayName && FIXED_PRINCIPAL_ALIASES[displayName]) {
      return FIXED_PRINCIPAL_ALIASES[displayName]!
    }
    const existing = displayName
      ? this.db.principal.find((row) => row.name === displayName || row.id === principal.id)
      : this.db.principal.find((row) => row.id === principal.id)
    if (existing) return String(existing.id)
    const created: Row = {
      id: principal.id,
      kind: 'user',
      name: displayName || principal.id,
      status: 'active',
      created_at: this.now(),
      updated_at: this.now(),
    }
    this.db.principal.push(created)
    if (!this.db.membership.some((row) => row.principal_id === created.id)) {
      this.db.membership.push({
        workspace_id: 'ws-default',
        principal_id: created.id,
        role: 'member',
        created_at: created.created_at,
      })
    }
    return created.id
  }

  workspaceId(): string {
    return String(this.db.workspace[0]?.id ?? 'ws-default')
  }

  idempotent<T>(scope: string, key: string, fingerprint: unknown, create: () => T): T {
    const cacheKey = `${scope}:${key}`
    const encoded = JSON.stringify(fingerprint)
    const existing = this.idempotency.get(cacheKey)
    if (existing) {
      if (existing.fingerprint !== encoded) {
        conflict('idempotency_conflict')
      }
      return structuredClone(existing.result) as T
    }
    const result = create()
    this.idempotency.set(cacheKey, { fingerprint: encoded, result: structuredClone(result) })
    return result
  }
}

export function findById(table: Row[], id: unknown): Row | undefined {
  return table.find((row) => String(row.id) === String(id))
}

export function requireRow(table: Row[], id: unknown, label: string): Row {
  const row = findById(table, id)
  if (!row) notFound(`${label}不存在`)
  return row
}
