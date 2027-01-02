import type { ApiRegistry, RouteRequest } from '@comlino/service'
import type { ProbeContract } from '../../../contracts/probe/index.js'

export function registerProbeRoute<
  Params = Record<string, never>,
  Query = Record<string, never>,
  Body = Record<string, never>,
  Response = unknown,
>(
  api: ApiRegistry,
  contract: ProbeContract<Params, Query, Body, Response>,
  handler: (request: RouteRequest) => Response | Promise<Response>,
): void {
  const schema: {
    params?: unknown
    querystring?: unknown
    body?: unknown
    response?: unknown
  } = {}
  if (contract.request.params !== undefined) schema.params = contract.request.params
  if (contract.request.query !== undefined) schema.querystring = contract.request.query
  if (contract.request.body !== undefined) schema.body = contract.request.body
  if (contract.response !== undefined) schema.response = contract.response

  api.register({
    id: contract.operationId,
    method: contract.method,
    path: contract.path,
    summary: contract.summary,
    tags: ['probe', contract.feature],
    access: contract.access,
    dataScope: contract.dataScope,
    ...(Object.keys(schema).length > 0 ? { schema } : {}),
    ...(contract.successStatus !== undefined
      ? { successStatus: contract.successStatus }
      : {}),
    handler,
  })
}
