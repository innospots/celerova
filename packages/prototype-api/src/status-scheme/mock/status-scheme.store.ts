import type { PrototypeStore } from '../../shared/prototype-store.js'
import { asRecord, booleanValue, requiredText } from '../../shared/domain.js'
import { invalid } from '../../shared/errors.js'

interface StatusEntry {
  id: string
  name: string
  category: string
  colorToken: string
  enabled: boolean
  initial: boolean
  terminal: boolean
}

interface TransitionEntry {
  from: string
  to: string
  enabled: boolean
  requiredFields: string[]
  guard?: Record<string, unknown>
  confirmMessage?: string
  requiredCondition?: Record<string, unknown>
}

function normalizeStatuses(value: unknown): StatusEntry[] {
  if (!Array.isArray(value) || value.length === 0) invalid('statuses', '状态列表不能为空')
  const seen = new Set<string>()
  return value.map((raw, index) => {
    const item = asRecord(raw)
    const id = requiredText(item.id ?? item.key, `statuses[${index}].id`)
    if (seen.has(id)) invalid('statuses', `状态 ID 重复：${id}`)
    seen.add(id)
    const category = requiredText(
      item.category ?? id,
      `statuses[${index}].category`,
    )
    return {
      id,
      name: requiredText(item.name ?? item.label ?? id, `statuses[${index}].name`),
      category,
      colorToken:
        typeof item.colorToken === 'string' && item.colorToken.trim()
          ? item.colorToken.trim()
          : 'gray',
      enabled: booleanValue(item.enabled, true),
      initial: Boolean(item.initial),
      terminal: booleanValue(item.terminal, category === 'done' || category === 'canceled'),
    }
  })
}

function normalizeTransitions(value: unknown, statuses: StatusEntry[]): TransitionEntry[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) invalid('transitions', '状态流转必须是数组')
  const ids = new Set(statuses.map((status) => status.id))
  return value.map((raw, index) => {
    const item = asRecord(raw)
    const from = requiredText(item.from, `transitions[${index}].from`)
    const to = requiredText(item.to, `transitions[${index}].to`)
    if (!ids.has(from) || !ids.has(to)) {
      invalid('transitions', `流转引用了不存在的状态：${from} → ${to}`)
    }
    const requiredFields = Array.isArray(item.requiredFields)
      ? item.requiredFields.map(String)
      : []
    const guard = asRecord(item.guard)
    const requiredCondition = asRecord(item.requiredCondition)
    const confirmMessage =
      typeof item.confirmMessage === 'string' && item.confirmMessage.trim()
        ? item.confirmMessage.trim()
        : undefined
    return {
      from,
      to,
      enabled: booleanValue(item.enabled, true),
      requiredFields,
      ...(Object.keys(guard).length > 0 ? { guard } : {}),
      ...(Object.keys(requiredCondition).length > 0 ? { requiredCondition } : {}),
      ...(confirmMessage !== undefined ? { confirmMessage } : {}),
    }
  })
}

export class StatusSchemeStore {
  constructor(private readonly store: PrototypeStore) {}

  get(): Record<string, unknown> {
    const scheme = this.store.config.statusScheme
    return {
      id: scheme.id,
      name: scheme.name,
      version: Number(scheme.version ?? 1),
      defaultStatus: scheme.defaultStatus,
      statuses: structuredClone(scheme.statuses),
      transitions: structuredClone(scheme.transitions),
      ...(scheme.disabledMap !== undefined
        ? { disabledMap: { ...scheme.disabledMap } }
        : {}),
    }
  }

  update(body: Record<string, unknown>): Record<string, unknown> {
    const current = this.store.config.statusScheme
    if ('expectedVersion' in body && Number(body.expectedVersion) !== Number(current.version ?? 1)) {
      invalid('expectedVersion', '状态方案版本冲突')
    }
    const requestedStatuses =
      'statuses' in body
        ? normalizeStatuses(body.statuses)
        : structuredClone(current.statuses).map((status) => ({
            ...status,
            initial: Boolean(status.initial),
            terminal: Boolean(status.terminal),
          }))
    const defaultStatus =
      typeof body.defaultStatus === 'string'
        ? body.defaultStatus
        : current.defaultStatus
    if (!requestedStatuses.some((status) => status.id === defaultStatus && status.enabled)) {
      invalid('defaultStatus', '默认状态必须存在且已启用')
    }
    const statuses = requestedStatuses.map((status) => ({
      ...status,
      initial: status.id === defaultStatus,
    }))
    const transitions = 'transitions' in body
      ? normalizeTransitions(body.transitions, statuses)
      : current.transitions.filter(
          (entry) =>
            statuses.some((status) => status.id === entry.from) &&
            statuses.some((status) => status.id === entry.to),
        )
    const disabledMap =
      'disabledMap' in body && body.disabledMap && typeof body.disabledMap === 'object'
        ? Object.fromEntries(
            Object.entries(asRecord(body.disabledMap)).map(([statusId, targetId]) => [
              statusId,
              String(targetId),
            ]),
          )
        : current.disabledMap
    const next = {
      ...current,
      name:
        typeof body.name === 'string' && body.name.trim()
          ? body.name.trim()
          : current.name,
      defaultStatus,
      statuses,
      transitions,
      ...(disabledMap !== undefined ? { disabledMap } : {}),
      version: Number(current.version ?? 1) + 1,
    }
    this.store.config.statusScheme = next
    return this.get()
  }
}
