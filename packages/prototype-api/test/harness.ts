import type { ApiRegistry } from '@comlino/service'
import { ALL_CONTRACTS, type ContractDefinition } from '@celerova/contracts'
import { registerPrototypeEndpoints } from '../src/register.js'
import { PrototypeStore } from '../src/shared/prototype-store.js'

export interface RegisteredRoute {
  id: string
  method: string
  path: string
  summary?: string
  access?: unknown
  dataScope?: unknown
  schema?: Record<string, unknown>
  successStatus?: number
  exposeSecretFields?: readonly string[]
  handler: (request: any) => unknown
}

export interface PrototypeHarness {
  readonly store: PrototypeStore
  readonly routes: RegisteredRoute[]
  request<T = any>(
    method: string,
    url: string,
    options?: {
      body?: Record<string, unknown>
      principal?: { id: string; displayName?: string }
    },
  ): Promise<T>
}

function matchPath(
  template: string,
  actual: string,
): { params: Record<string, string> } | undefined {
  const expected = template.split('/').filter(Boolean)
  const received = actual.split('/').filter(Boolean)
  if (expected.length !== received.length) return undefined
  const params: Record<string, string> = {}
  for (let index = 0; index < expected.length; index += 1) {
    const segment = expected[index]!
    const value = received[index]!
    if (segment.startsWith(':')) params[segment.slice(1)] = decodeURIComponent(value)
    else if (segment !== value) return undefined
  }
  return { params }
}

export function createPrototypeHarness(): PrototypeHarness {
  const routes: RegisteredRoute[] = []
  const api = {
    register(route: RegisteredRoute) {
      routes.push(route)
      return () => undefined
    },
  } as unknown as ApiRegistry
  const store = new PrototypeStore()
  registerPrototypeEndpoints(api, store)

  return {
    store,
    routes,
    async request<T = any>(
      method: string,
      url: string,
      options: {
        body?: Record<string, unknown>
        principal?: { id: string; displayName?: string }
      } = {},
    ) {
      const [pathValue = '', queryValue = ''] = url.split('?')
      const matched = routes.find((route) => {
        if (route.method !== method.toUpperCase()) return false
        return matchPath(route.path, pathValue) !== undefined
      })
      if (!matched) throw new Error(`No route for ${method} ${url}`)
      const matchedPath = matchPath(matched.path, pathValue)!
      const query: Record<string, string> = {}
      for (const [key, value] of new URLSearchParams(queryValue)) query[key] = value
      const principal = options.principal ?? { id: 'u-1', displayName: '演示管理员' }
      return (await matched.handler({
        context: { principal },
        params: matchedPath.params,
        query,
        body: options.body ?? {},
      })) as T
    },
  }
}

export function contractsById(): Map<string, ContractDefinition<any, any, any, any>> {
  return new Map(ALL_CONTRACTS.map((contract) => [contract.operationId, contract]))
}
