import type { ApiRegistry } from '@comlino/service'
import { PreviewWorkspacePlanContract } from '@celerova/contracts'
import { bindContract } from '../../shared/contract-binding.js'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { invalid } from '../../shared/errors.js'
import { WorkspaceStore } from '../mock/workspace.store.js'

export function bindPreviewWorkspacePlanEndpoint(
  api: ApiRegistry,
  store: PrototypeStore,
): void {
  const workspace = new WorkspaceStore(store)
  bindContract(api, PreviewWorkspacePlanContract, store, ({ actorId, body }) => {
    if (typeof body.message !== 'string' || !body.message.trim() || body.message.length > 200) {
      invalid('message', '请输入 1 至 200 字的计划目标')
    }
    return workspace.previewPlan(actorId, body)
  })
}
