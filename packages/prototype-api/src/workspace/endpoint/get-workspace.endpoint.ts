import type { ApiRegistry } from '@comlino/service'
import { GetWorkspaceContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { WorkspaceStore } from '../mock/workspace.store.js'

export function bindGetWorkspaceEndpoint(api: ApiRegistry, store: PrototypeStore): void {
  const workspace = new WorkspaceStore(store)
  bindContract(api, GetWorkspaceContract, store, ({ actorId }) => workspace.get(actorId))
}
