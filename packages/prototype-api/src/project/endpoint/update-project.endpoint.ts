import type { ApiRegistry } from '@comlino/service'
import { UpdateProjectContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ProjectStore } from '../mock/project.store.js'

export function bindUpdateProjectEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const projects = new ProjectStore(store)
  bindContract(api, UpdateProjectContract, store, ({ params, body }) =>
    projects.update(String(params.id), body),
  )
}
