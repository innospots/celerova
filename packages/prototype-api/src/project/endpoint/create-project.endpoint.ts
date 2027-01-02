import type { ApiRegistry } from '@comlino/service'
import { CreateProjectContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ProjectStore } from '../mock/project.store.js'

export function bindCreateProjectEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const projects = new ProjectStore(store)
  bindContract(api, CreateProjectContract, store, ({ actorId, body }) =>
    projects.create(actorId, body),
  )
}
