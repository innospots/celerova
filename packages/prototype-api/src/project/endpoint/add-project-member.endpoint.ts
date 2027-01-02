import type { ApiRegistry } from '@comlino/service'
import { AddProjectMemberContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { ProjectStore } from '../mock/project.store.js'

export function bindAddProjectMemberEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const projects = new ProjectStore(store)
  bindContract(api, AddProjectMemberContract, store, ({ params, body }) =>
    projects.addMember(String(params.id), body),
  )
}
