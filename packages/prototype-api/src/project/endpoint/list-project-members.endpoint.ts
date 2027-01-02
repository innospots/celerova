import type { ApiRegistry } from '@comlino/service'
import { ListProjectMembersContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ProjectStore } from '../mock/project.store.js'

export function bindListProjectMembersEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const projects = new ProjectStore(store)
  bindContract(api, ListProjectMembersContract, store, ({ params }) =>
    projects.members(String(params.id)),
  )
}
