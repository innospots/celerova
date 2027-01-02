import type { HttpAdapter } from '@pactor-app/runtime'
import type { ConsoleFetcher } from '../models/task-data-source'

interface ErrorWithStatus extends Error {
  status?: number
  code?: string
  details?: unknown
  requestId?: string
}

function responseOf(data: unknown, status: number): Response {
  return new Response(data === undefined ? null : JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function statusFromError(error: ErrorWithStatus): number {
  if (typeof error.status === 'number') return error.status
  const matched = /http request failed:\s*(\d{3})/i.exec(error.message)
  if (matched) return Number(matched[1])
  return 500
}

function messageForStatus(status: number, fallback: string): string {
  if (status === 401) return '登录状态已失效，请重新登录。'
  if (status === 403) return '当前账号没有执行此操作的权限。'
  if (status === 404) return '请求的资源不存在。'
  if (status === 409) return '数据已被其他操作更新，请刷新后重试。'
  if (status === 422) return '提交的数据不符合校验规则。'
  return fallback
}

function firstDetail(details: unknown): { code?: string; message?: string } {
  if (!Array.isArray(details)) return {}
  const row = details.find(
    (entry) => entry !== null && typeof entry === 'object',
  ) as Record<string, unknown> | undefined
  if (!row) return {}
  return {
    ...(typeof row.code === 'string' && row.code.trim() ? { code: row.code.trim() } : {}),
    ...(typeof row.message === 'string' && row.message.trim()
      ? { message: row.message.trim() }
      : {}),
  }
}

export function createConsoleFetcher(http: HttpAdapter): ConsoleFetcher {
  return async (input, init) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
    const method = (init?.method ?? 'GET').toUpperCase()
    let body: unknown
    if (typeof init?.body === 'string' && init.body.length > 0) {
      try {
        body = JSON.parse(init.body)
      } catch {
        body = init.body
      }
    } else if (init?.body !== undefined && init?.body !== null) {
      body = init.body
    }
    try {
      const data = await http.request({
        method,
        url,
        ...(body !== undefined ? { body } : {}),
      })
      return responseOf(data, 200)
    } catch (error) {
      const typed = error as ErrorWithStatus
      const status = statusFromError(typed)
      const detail = firstDetail(typed.details)
      const reason =
        status === 401 || status === 403
          ? messageForStatus(status, typed.message)
          : detail.code && detail.code !== 'INVALID'
            ? detail.code
            : detail.message ?? messageForStatus(status, typed.message)
      return responseOf(
        {
          reason,
          code:
            typed.code ??
            detail.code ??
            (status === 500 ? 'SERVICE_UNAVAILABLE' : `HTTP_${status}`),
          message: detail.message ?? typed.message,
          ...(typed.details !== undefined ? { details: typed.details } : {}),
          ...(typed.requestId !== undefined ? { requestId: typed.requestId } : {}),
        },
        status,
      )
    }
  }
}
