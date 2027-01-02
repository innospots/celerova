import type { Context } from 'cordis'
import type { ApiRegistry } from '@comlino/service'
import { ProbeItemStore, registerProbeEndpoints } from './probe/index.js'

export default function component(context: Context): void {
  const api = context.get('api') as ApiRegistry
  registerProbeEndpoints(api, new ProbeItemStore())
}

component.inject = ['api']
