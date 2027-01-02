import { CommonCodes, ValidationError } from '@comlino/base'
import type { ApiRegistry } from '@comlino/service'
import { CreateProbeItemContract } from '../../../contracts/probe/index.js'
import type { ProbeItemStore } from '../mock/probe-item.store.js'
import { registerProbeRoute } from './register-probe-route.js'

export function registerCreateProbeItemEndpoint(
  api: ApiRegistry,
  store: ProbeItemStore,
): void {
  registerProbeRoute(api, CreateProbeItemContract, (request) => {
    const body = request.body as { name?: unknown }
    const name = typeof body.name === 'string' ? body.name : ''
    if (!name.trim()) {
      throw new ValidationError(
        [{ field: 'name', code: 'INVALID', message: '探针名称不能为空' }],
        CommonCodes.INVALID_ARGUMENT,
      )
    }
    return { item: store.create(name) }
  })
}
