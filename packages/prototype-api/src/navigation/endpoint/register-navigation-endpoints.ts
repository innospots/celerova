import type { ApiRegistry } from '@comlino/service'
import type { PrototypeStore } from '../../shared/prototype-store.js'
import { bindCreateNavigationEndpoint } from './create-navigation.endpoint.js'
import { bindDeleteNavigationEndpoint } from './delete-navigation.endpoint.js'
import { bindListDimensionValuesEndpoint } from './list-dimension-values.endpoint.js'
import { bindListNavigationEndpoint } from './list-navigation.endpoint.js'
import { bindUpdateNavigationEndpoint } from './update-navigation.endpoint.js'

export function registerNavigationEndpoints(api: ApiRegistry, store: PrototypeStore): void {
  bindListNavigationEndpoint(api, store)
  bindCreateNavigationEndpoint(api, store)
  bindUpdateNavigationEndpoint(api, store)
  bindDeleteNavigationEndpoint(api, store)
  bindListDimensionValuesEndpoint(api, store)
}
