import type { ContractDefinition } from '@celerova/contracts'
import type { ApiRegistry, RouteRequest } from '@comlino/service'
import type { PrototypeStore } from './prototype-store.js'

export interface HandlerInput<P = Record<string, unknown>, Q = Record<string, unknown>, B = Record<string, unknown>> {
  store: PrototypeStore
  actorId: string
  params: P
  query: Q
  body: B
  request: RouteRequest
}

export type ContractHandler = (input: HandlerInput<any, any, any>) => unknown | Promise<unknown>

export function bindContract(
  api: ApiRegistry,
  contract: ContractDefinition<any, any, any, any>,
  store: PrototypeStore,
  handler: ContractHandler
): void {
  const schema: { params?: unknown; querystring?: unknown; body?: unknown; response?: unknown } = {}
  if (contract.request.params !== undefined) schema.params = contract.request.params
  if (contract.request.query !== undefined) schema.querystring = contract.request.query
  if (contract.request.body !== undefined) schema.body = contract.request.body
  if (contract.response !== undefined) schema.response = contract.response

  api.register({
    id: contract.operationId,
    method: contract.method,
    path: contract.path,
    summary: contract.summary,
    tags: ['celerova', contract.feature],
    access: contract.access as never,
    dataScope: contract.dataScope as never,
    ...(Object.keys(schema).length > 0 ? { schema } : {}),
    ...(contract.successStatus !== undefined ? { successStatus: contract.successStatus } : {}),
    ...(contract.exposeSecretFields !== undefined
      ? { exposeSecretFields: contract.exposeSecretFields }
      : {}),
    handler: (request) => {
      const actorId = store.resolvePrincipal({
        id: request.context.principal.id,
        ...(request.context.principal.displayName !== undefined
          ? { displayName: request.context.principal.displayName }
          : {}),
      })
      return handler({
        store,
        actorId,
        params: (request.params ?? {}) as Record<string, unknown>,
        query: (request.query ?? {}) as Record<string, unknown>,
        body: (request.body ?? {}) as Record<string, unknown>,
        request,
      })
    },
  })
}
