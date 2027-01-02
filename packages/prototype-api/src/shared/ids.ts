import type { PrototypeStore } from './prototype-store.js'

export function nextEntityId(store: PrototypeStore, prefix: string): string {
  return `${prefix}_${store.nextSequence().toString(36).padStart(8, '0')}`
}

export function requestActorId(store: PrototypeStore, principal: { id: string; displayName?: string }): string {
  return store.resolvePrincipal(principal)
}
