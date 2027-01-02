import type { Context } from 'cordis'
import type { ApiRegistry } from '@comlino/service'
import { registerPrototypeEndpoints } from './register.js'
import { PrototypeStore } from './shared/prototype-store.js'

export default function component(context: Context): void {
  const state = new PrototypeStore()
  const api = context.get('api') as ApiRegistry
  registerPrototypeEndpoints(api, state)
}

component.inject = ['api']
