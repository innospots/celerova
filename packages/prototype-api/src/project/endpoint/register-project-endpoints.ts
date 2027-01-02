import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindAddProjectMemberEndpoint } from './add-project-member.endpoint.js'
import { bindCreateProjectEndpoint } from './create-project.endpoint.js'
import { bindGetProjectEndpoint } from './get-project.endpoint.js'
import { bindListProjectMembersEndpoint } from './list-project-members.endpoint.js'
import { bindListProjectsEndpoint } from './list-projects.endpoint.js'
import { bindUpdateProjectEndpoint } from './update-project.endpoint.js'

export function registerProjectEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListProjectsEndpoint(api, store)
  bindCreateProjectEndpoint(api, store)
  bindGetProjectEndpoint(api, store)
  bindUpdateProjectEndpoint(api, store)
  bindListProjectMembersEndpoint(api, store)
  bindAddProjectMemberEndpoint(api, store)
}
