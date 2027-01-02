import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindGetAppearanceEndpoint } from './get-appearance.endpoint.js'
import { bindUpdateAppearanceEndpoint } from './update-appearance.endpoint.js'

export function registerAppearanceEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindGetAppearanceEndpoint(api, store)
  bindUpdateAppearanceEndpoint(api, store)
}
