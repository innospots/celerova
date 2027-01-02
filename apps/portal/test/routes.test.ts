// @vitest-environment jsdom

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parse } from 'yaml'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  PortalHttpError,
  createPortalTransport,
  unwrapComlinoEnvelope,
} from '../src/web/host/http-adapter'

const fetchMock = vi.fn()

afterEach(() => {
  document.cookie = 'comlino_csrf=; Max-Age=0; path=/'
  fetchMock.mockReset()
  vi.unstubAllGlobals()
})

function stubFetch(response: Response): void {
  fetchMock.mockResolvedValue(response)
  vi.stubGlobal('fetch', fetchMock)
}

describe('portal HTTP transport', () => {
  it('unwraps successful Comlino envelopes', () => {
    expect(unwrapComlinoEnvelope({ success: true, data: { id: 'task-1' } })).toEqual({
      id: 'task-1',
    })
    expect(unwrapComlinoEnvelope({ id: 'plain' })).toEqual({ id: 'plain' })
  })

  it('throws PortalHttpError for failed envelopes', () => {
    expect(() =>
      unwrapComlinoEnvelope({
        success: false,
        code: 'CONFLICT',
        message: '版本已过期',
        details: { expectedVersion: 3 },
        requestId: 'req-1',
      }),
    ).toThrowError(PortalHttpError)

    try {
      unwrapComlinoEnvelope({
        success: false,
        code: 'CONFLICT',
        message: '版本已过期',
        details: { expectedVersion: 3 },
        requestId: 'req-1',
      })
    } catch (error) {
      expect(error).toBeInstanceOf(PortalHttpError)
      const typed = error as PortalHttpError
      expect(typed.code).toBe('CONFLICT')
      expect(typed.message).toBe('版本已过期')
      expect(typed.details).toEqual({ expectedVersion: 3 })
      expect(typed.requestId).toBe('req-1')
    }
  })

  it('sends JSON with CSRF and credentials, then unwraps the response', async () => {
    document.cookie = 'comlino_csrf=token-123; path=/'
    stubFetch(
      new Response(JSON.stringify({ success: true, data: { id: 'task-1' } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const transport = createPortalTransport()

    const result = await transport.adapter.request({
      method: 'POST',
      url: '/api/v1/tasks',
      params: { scope: 'mine', page: 2 },
      body: { title: '新任务' },
    })

    expect(result).toEqual({ id: 'task-1' })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('/api/v1/tasks?scope=mine&page=2')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(init.body).toBe(JSON.stringify({ title: '新任务' }))
    expect(init.headers).toMatchObject({
      'content-type': 'application/json',
      'x-comlino-csrf': 'token-123',
    })
  })

  it('returns plain JSON responses without an envelope', async () => {
    stubFetch(
      new Response(JSON.stringify({ items: [] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )
    const transport = createPortalTransport()

    await expect(
      transport.adapter.request({ method: 'GET', url: '/api/v1/labels' }),
    ).resolves.toEqual({ items: [] })
  })

  it('maps HTTP errors and Comlino error envelopes to PortalHttpError', async () => {
    stubFetch(
      new Response(
        JSON.stringify({
          success: false,
          code: 'FORBIDDEN',
          message: '当前账号无权执行该操作',
          requestId: 'req-403',
        }),
        { status: 403, headers: { 'content-type': 'application/json' } },
      ),
    )
    const transport = createPortalTransport()

    await expect(
      transport.adapter.request({ method: 'DELETE', url: '/api/v1/tasks/task-1' }),
    ).rejects.toMatchObject({
      name: 'PortalHttpError',
      status: 403,
      code: 'FORBIDDEN',
      message: '当前账号无权执行该操作',
      requestId: 'req-403',
    })
  })
})

describe('portal sitemap', () => {
  const portalRoot = process.cwd().endsWith('/apps/portal')
    ? process.cwd()
    : resolve(process.cwd(), 'apps/portal')
  const sitemap = parse(
    readFileSync(resolve(portalRoot, 'src/server/yaml/sitemap.yaml'), 'utf8'),
  ) as {
    pages: Array<{ id: string; path?: string; title: string }>
    menus: Array<{
      id: string
      pageId: string
      path?: string
      hidden?: boolean
      activeMenu?: string
      resource?: string
    }>
  }

  it('registers every product route and hidden deep link', () => {
    const paths = new Set(sitemap.menus.map((menu) => menu.path).filter(Boolean))
    for (const expected of [
      '/login',
      '/workspace',
      '/projects',
      '/tasks/board',
      '/tasks/detail',
      '/milestones',
      '/messages',
      '/members',
      '/tasks/settings',
      '/settings/themes',
    ]) {
      expect(paths.has(expected), expected).toBe(true)
    }
  })

  it('keeps hidden routes reachable without showing them in primary navigation', () => {
    const taskDetail = sitemap.menus.find((menu) => menu.path === '/tasks/detail')
    expect(taskDetail?.hidden).toBe(true)
    expect(taskDetail?.activeMenu).toBe('task-board')
    expect(taskDetail?.resource).toBe('celerova.task:view')

    const themes = sitemap.menus.find((menu) => menu.path === '/settings/themes')
    expect(themes?.hidden).toBe(true)
    expect(themes?.resource).toBe('celerova.appearance:view')
  })

  it('uses unique ids and page paths', () => {
    const menuIds = sitemap.menus.map((menu) => menu.id)
    expect(new Set(menuIds).size).toBe(menuIds.length)
    const routedPaths = sitemap.menus
      .map((menu) => menu.path)
      .filter((path): path is string => typeof path === 'string')
    expect(new Set(routedPaths).size).toBe(routedPaths.length)
  })
})
