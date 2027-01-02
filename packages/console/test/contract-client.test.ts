// @vitest-environment node
import type { HttpAdapter, HttpRequestConfig } from '@pactor-app/runtime'
import { describe, expect, it } from 'vitest'
import {
  ConsoleApiError,
  createConsoleApi,
} from '../src/clients/shared/api/console-api'
import {
  createConsoleFetcher,
} from '../src/clients/shared/api/console-fetcher'
import {
  apiPath,
  contractPath,
  getContract,
  withQuery,
} from '../src/clients/shared/api/contract-path'
import { listExtensionSlotEntries } from '../src/clients/shared/components/ConsoleExtensionSlot'

function adapterReturning(data: unknown, calls?: HttpRequestConfig[]): HttpAdapter {
  return {
    async request(config) {
      calls?.push(config)
      return data
    },
  }
}

describe('console contract client', () => {
  it('resolves operations and encodes path and query values', () => {
    expect(getContract('celerova.task.get').path).toBe('/api/v1/tasks/:id')
    expect(contractPath('celerova.task.get', { id: 'task/a b' })).toBe(
      '/api/v1/tasks/task%2Fa%20b',
    )
    expect(() => contractPath('celerova.task.get')).toThrow('缺少路径参数 id')
    expect(() => getContract('missing.operation')).toThrow('未知契约操作')
    expect(
      withQuery('/api/v1/tasks', {
        search: '发布 验收',
        limit: 20,
        empty: '',
        missing: undefined,
      }),
    ).toBe('/api/v1/tasks?search=%E5%8F%91%E5%B8%83+%E9%AA%8C%E6%94%B6&limit=20')
    expect(apiPath('celerova.notification.update', { id: 7 })).toBe(
      '/api/v1/notifications/7',
    )
  })

  it('sends typed requests through the host HttpAdapter', async () => {
    const calls: HttpRequestConfig[] = []
    const api = createConsoleApi(adapterReturning({ ok: true }, calls))
    await api.request('celerova.task.get', { params: { id: 'task/1' } })
    await api.request('celerova.task.query', {
      query: { include: true },
      body: { limit: 10 },
    })
    await api.appearance.update({ theme: 'qing-hui' })
    expect(calls[0]).toMatchObject({
      method: 'GET',
      url: '/api/v1/tasks/task%2F1',
    })
    expect(calls[1]).toMatchObject({
      method: 'POST',
      url: '/api/v1/tasks/query',
      params: { include: true },
      body: { limit: 10 },
    })
    expect(calls[2]).toMatchObject({
      method: 'PATCH',
      url: '/api/v1/appearance',
      body: { theme: 'qing-hui' },
    })
  })

  it('normalizes transport failures into ConsoleApiError', async () => {
    const http: HttpAdapter = {
      async request() {
        throw Object.assign(new Error('http request failed: 409'), {
          status: 409,
          code: 'RESOURCE_CONFLICT',
          details: { expectedVersion: 2 },
          requestId: 'req-1',
        })
      },
    }
    const api = createConsoleApi(http)
    await expect(
      api.request('celerova.task.update', {
        params: { id: 'task-1' },
        body: { title: 'x' },
      }),
    ).rejects.toMatchObject({
      name: 'ConsoleApiError',
      code: 'RESOURCE_CONFLICT',
      status: 409,
      details: { expectedVersion: 2 },
      requestId: 'req-1',
    })
  })

  it('maps HttpAdapter failures into fetch-compatible responses', async () => {
    const http: HttpAdapter = {
      async request(config) {
        if (config.url === '/api/v1/workspace') return { name: '工作空间' }
        throw Object.assign(new Error('http request failed: 403'), {
          status: 403,
          code: 'AUTH_FORBIDDEN',
          details: [
            {
              field: 'task',
              code: 'AUTH.FORBIDDEN',
              message: '无权执行该操作',
            },
          ],
        })
      },
    }
    const fetcher = createConsoleFetcher(http)
    const ok = await fetcher('/api/v1/workspace')
    expect(ok.status).toBe(200)
    expect(await ok.json()).toEqual({ name: '工作空间' })

    const forbidden = await fetcher('/api/v1/tasks/seed-1', {
      method: 'PATCH',
      body: JSON.stringify({ title: 'x' }),
    })
    expect(forbidden.status).toBe(403)
    expect(await forbidden.json()).toMatchObject({
      code: 'AUTH_FORBIDDEN',
      reason: '当前账号没有执行此操作的权限。',
    })
  })

  it('returns typed errors from an unexpected transport shape', async () => {
    const http: HttpAdapter = {
      async request() {
        throw new Error('http request failed: 422')
      },
    }
    const error = await createConsoleApi(http)
      .request('celerova.task.create', { body: { title: '' } })
      .catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(ConsoleApiError)
    expect(error).toMatchObject({ status: 422, code: 'HTTP_422' })
  })

  it('lists only registered public slot contributions in stable order', () => {
    const first = () => null
    const second = () => null
    const ignored = () => null
    const registry = {
      list: () => [
        'celerova.slot.task-detail.sidebar.zeta',
        'other.slot.task-detail.sidebar.alpha',
        'celerova.slot.task-detail.sidebar.alpha',
        'celerova.slot.project.detail.beta',
      ],
      get: (name: string) =>
        name.endsWith('.alpha')
          ? { component: second }
          : name.endsWith('.zeta')
            ? first
            : ignored,
    }
    const entries = listExtensionSlotEntries(registry, 'task-detail.sidebar')
    expect(entries.map((entry) => entry.name)).toEqual([
      'celerova.slot.task-detail.sidebar.alpha',
      'celerova.slot.task-detail.sidebar.zeta',
    ])
    expect(entries[0]!.entry.component).toBe(second)
    expect(entries[1]!.entry.component).toBe(first)
    expect(listExtensionSlotEntries(undefined, 'task-detail.sidebar')).toEqual([])
    expect(
      listExtensionSlotEntries(
        { list: () => ['celerova.slot.task-detail.sidebar.invalid'], get: () => ({}) },
        'task-detail.sidebar',
      ),
    ).toEqual([])
  })
})
