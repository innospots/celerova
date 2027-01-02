import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindGetWorkspaceEndpoint } from './get-workspace.endpoint.js'
import { bindPreviewWorkspacePlanEndpoint } from './preview-workspace-plan.endpoint.js'

export function registerWorkspaceEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindGetWorkspaceEndpoint(api, store)
  bindPreviewWorkspacePlanEndpoint(api, store)
}
