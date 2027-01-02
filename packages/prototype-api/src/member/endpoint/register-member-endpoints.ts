import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindListMembersEndpoint } from './list-members.endpoint.js'

export function registerMemberEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListMembersEndpoint(api, store)
}
