import type { ApiRegistry } from '@comlino/service'
import { GetProjectContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ProjectStore } from '../mock/project.store.js'

export function bindGetProjectEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const projects = new ProjectStore(store)
  bindContract(api, GetProjectContract, store, ({ params }) =>
    projects.get(String(params.id)),
  )
}
