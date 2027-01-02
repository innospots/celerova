export interface ProbeContract<
  Params = Record<string, never>,
  Query = Record<string, never>,
  Body = Record<string, never>,
  Response = unknown,
> {
  readonly operationId: string
  readonly feature: string
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  readonly path: string
  readonly summary: string
  readonly access: {
    readonly type: 'resource'
    readonly resource: string
    readonly scope: 'workspace'
  }
  readonly dataScope: {
    readonly require: 'workspace'
  }
  readonly request: {
    readonly params?: unknown
    readonly query?: unknown
    readonly body?: unknown
  }
  readonly response: unknown
  readonly errors: readonly string[]
  readonly successStatus?: number
  readonly _types?: {
    readonly params: Params
    readonly query: Query
    readonly body: Body
    readonly response: Response
  }
}

export function defineProbeContract<
  Params = Record<string, never>,
  Query = Record<string, never>,
  Body = Record<string, never>,
  Response = unknown,
>(
  contract: ProbeContract<Params, Query, Body, Response>,
): ProbeContract<Params, Query, Body, Response> {
  return contract
}
