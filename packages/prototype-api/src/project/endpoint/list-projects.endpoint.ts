import type { ApiRegistry } from '@comlino/service'
import { ListProjectsContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ProjectStore } from '../mock/project.store.js'

export function bindListProjectsEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const projects = new ProjectStore(store)
  bindContract(api, ListProjectsContract, store, ({ query }) => projects.list(query))
}
