import type { HttpAdapter, HttpRequestConfig } from '@pactor-app/runtime'
import { getContract } from './contract-path'

export interface ConsoleApiErrorShape {
  code: string
  message: string
  status?: number
  details?: unknown
  requestId?: string
}

export class ConsoleApiError extends Error implements ConsoleApiErrorShape {
  readonly code: string
  readonly status?: number
  readonly details?: unknown
  readonly requestId?: string

  constructor(shape: ConsoleApiErrorShape) {
    super(shape.message)
    this.name = 'ConsoleApiError'
    this.code = shape.code
    if (shape.status !== undefined) this.status = shape.status
    if (shape.details !== undefined) this.details = shape.details
    if (shape.requestId !== undefined) this.requestId = shape.requestId
  }
}

export interface ContractRequestOptions {
  params?: Record<string, string | number>
  query?: Record<string, string | number | boolean | undefined | null>
  body?: unknown
}

function invoke(
  http: HttpAdapter,
  operationId: string,
  options: ContractRequestOptions = {},
): Promise<unknown> {
  const contract = getContract(operationId)
  const url = contract.path.replace(/:([A-Za-z0-9_]+)/g, (_, key: string) => {
    const value = options.params?.[key]
    if (value === undefined) throw new ConsoleApiError({
      code: 'VALIDATION_FAILED',
      message: `缺少路径参数 ${key}`,
    })
    return encodeURIComponent(String(value))
  })
  const config: HttpRequestConfig = {
    method: contract.method,
    url,
    ...(options.query !== undefined ? { params: options.query } : {}),
    ...(options.body !== undefined ? { body: options.body } : {}),
  }
  return http.request(config).catch((error: unknown) => {
    const typed = error as Error & {
      status?: number
      code?: string
      details?: unknown
      requestId?: string
    }
    if (typed instanceof ConsoleApiError) throw typed
    const matched = /http request failed:\s*(\d{3})/i.exec(typed.message)
    const status = typed.status ?? (matched ? Number(matched[1]) : undefined)
    throw new ConsoleApiError({
      code: typed.code ?? (status !== undefined ? `HTTP_${status}` : 'SERVICE_UNAVAILABLE'),
      message: typed.message || '请求失败',
      ...(status !== undefined ? { status } : {}),
      ...(typed.details !== undefined ? { details: typed.details } : {}),
      ...(typed.requestId !== undefined ? { requestId: typed.requestId } : {}),
    })
  })
}

export interface ConsoleApi {
  request<T = unknown>(operationId: string, options?: ContractRequestOptions): Promise<T>
  appearance: {
    get(): Promise<Record<string, unknown>>
    update(body: Record<string, unknown>): Promise<Record<string, unknown>>
  }
  notifications: {
    list(query?: Record<string, string | number | boolean | undefined | null>): Promise<Record<string, unknown>>
  }
  capabilities: {
    list(): Promise<Record<string, unknown>>
  }
}

export function createConsoleApi(http: HttpAdapter): ConsoleApi {
  return {
    async request<T = unknown>(
      operationId: string,
      options: ContractRequestOptions = {},
    ): Promise<T> {
      return (await invoke(http, operationId, options)) as T
    },
    appearance: {
      get: () => invoke(http, 'celerova.appearance.get') as Promise<Record<string, unknown>>,
      update: (body) =>
        invoke(http, 'celerova.appearance.update', { body }) as Promise<Record<string, unknown>>,
    },
    notifications: {
      list: (query = {}) =>
        invoke(http, 'celerova.notification.list', { query }) as Promise<Record<string, unknown>>,
    },
    capabilities: {
      list: () =>
        invoke(http, 'celerova.capability.list') as Promise<Record<string, unknown>>,
    },
  }
}
