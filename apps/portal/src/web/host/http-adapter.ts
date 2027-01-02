import type { PactorHttpHooks } from '@pactor-app/app'
import type {
  HttpAdapter,
  HttpRequestConfig,
} from '@pactor-app/runtime'
import { withCsrfHeader } from '@comlino/ui-modules'

interface ComlinoEnvelope {
  success?: unknown
  code?: unknown
  data?: unknown
  message?: unknown
  details?: unknown
  requestId?: unknown
}

export class PortalHttpError extends Error {
  readonly code: string
  readonly status?: number
  readonly details?: unknown
  readonly requestId?: string

  constructor(shape: {
    code: string
    message: string
    status?: number
    details?: unknown
    requestId?: string
  }) {
    super(shape.message)
    this.name = 'PortalHttpError'
    this.code = shape.code
    if (shape.status !== undefined) this.status = shape.status
    if (shape.details !== undefined) this.details = shape.details
    if (shape.requestId !== undefined) this.requestId = shape.requestId
  }
}

export interface PortalTransport {
  readonly pactorHooks: PactorHttpHooks
  readonly adapter: HttpAdapter
}

function isComlinoEnvelope(
  value: unknown,
): value is ComlinoEnvelope & { success: boolean } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ComlinoEnvelope).success === 'boolean'
  )
}

export function unwrapComlinoEnvelope(payload: unknown): unknown {
  if (!isComlinoEnvelope(payload)) return payload
  if (payload.success) return payload.data

  const message =
    typeof payload.message === 'string' && payload.message.trim()
      ? payload.message
      : '请求失败'
  throw new PortalHttpError({
    code: typeof payload.code === 'string' ? payload.code : 'UNKNOWN',
    message,
    ...(payload.details !== undefined ? { details: payload.details } : {}),
    ...(typeof payload.requestId === 'string' ? { requestId: payload.requestId } : {}),
  })
}

function requestUrl(config: HttpRequestConfig): string {
  if (!config.params) return config.url
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(config.params)) {
    if (value !== undefined && value !== null) search.set(key, String(value))
  }
  const query = search.toString()
  if (!query) return config.url
  return `${config.url}${config.url.includes('?') ? '&' : '?'}${query}`
}

async function parseResponse(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return text
  }
}

function errorFromResponse(status: number, payload: unknown): PortalHttpError {
  if (
    typeof payload === 'object' &&
    payload !== null &&
    typeof (payload as ComlinoEnvelope).success === 'boolean'
  ) {
    const envelope = payload as ComlinoEnvelope
    return new PortalHttpError({
      status,
      code: typeof envelope.code === 'string' ? envelope.code : `HTTP_${status}`,
      message:
        typeof envelope.message === 'string' && envelope.message.trim()
          ? envelope.message
          : `请求失败（${status}）`,
      ...(envelope.details !== undefined ? { details: envelope.details } : {}),
      ...(typeof envelope.requestId === 'string'
        ? { requestId: envelope.requestId }
        : {}),
    })
  }
  return new PortalHttpError({
    status,
    code: `HTTP_${status}`,
    message:
      typeof payload === 'string' && payload.trim()
        ? payload
        : `请求失败（${status}）`,
  })
}

export function createPortalTransport(): PortalTransport {
  const pactorHooks: PactorHttpHooks = {
    request: (config) =>
      withCsrfHeader({
        ...config,
        headers: { ...(config.headers ?? {}) },
      }),
    response: unwrapComlinoEnvelope,
  }
  const adapter: HttpAdapter = {
    async request(config) {
      const prepared = await pactorHooks.request?.(config)
      const request = prepared ?? config
      const headers: Record<string, string> = { ...(request.headers ?? {}) }
      let body: BodyInit | undefined
      if (request.body !== undefined) {
        headers['content-type'] ??= 'application/json'
        body = JSON.stringify(request.body)
      }
      const response = await fetch(requestUrl(request), {
        method: (request.method ?? 'GET').toUpperCase(),
        headers,
        ...(body !== undefined ? { body } : {}),
        credentials: 'include',
      })
      const payload = await parseResponse(response)
      if (!response.ok) throw errorFromResponse(response.status, payload)
      return pactorHooks.response ? pactorHooks.response(payload) : payload
    },
  }
  return {
    pactorHooks,
    adapter,
  }
}

export const portalTransport = createPortalTransport()
