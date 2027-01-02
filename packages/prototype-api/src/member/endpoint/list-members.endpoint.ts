import type { ApiRegistry } from '@comlino/service'
import { ListMembersContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { workspaceMembers } from '../../shared/domain.js'

export function bindListMembersEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  bindContract(api, ListMembersContract, store, ({ query }) => {
    const kind = typeof query.kind === 'string' ? query.kind : ''
    const search = typeof query.search === 'string' ? query.search.trim().toLowerCase() : ''
    const members = workspaceMembers(store).filter((member) => {
      if (kind && member.kind !== kind) return false
      if (search && !`${String(member.name)} ${String(member.id)}`.toLowerCase().includes(search)) return false
      return true
    })
    return { members }
  })
}
