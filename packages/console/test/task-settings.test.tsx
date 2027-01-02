import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TaskSettingsView } from '../src/clients/settings/components/TaskSettingsView'
import type { FieldsFetcher } from '../src/clients/shared/models/field-dictionary-utils'

const statusScheme = {
  id: 'default',
  version: 3,
  name: '默认方案',
  defaultStatus: 'todo',
  statuses: [
    {
      id: 'todo',
      name: '待处理',
      category: 'todo',
      colorToken: 'gray',
      enabled: true,
      initial: true,
    },
    {
      id: 'active',
      name: '进行中',
      category: 'active',
      colorToken: 'blue',
      enabled: true,
    },
    {
      id: 'done',
      name: '已完成',
      category: 'done',
      colorToken: 'green',
      enabled: true,
      terminal: true,
    },
  ],
  transitions: [
    { from: 'todo', to: 'active', enabled: true },
    { from: 'active', to: 'done', enabled: true },
  ],
}

const fieldAccess = {
  version: 2,
  roles: ['admin', 'member'],
  rules: {
    customerTier: {
      admin: { access: 'write' },
      member: { access: 'read' },
    },
  },
}

const fields = {
  fields: [
    {
      fieldId: 'customerTier',
      key: 'customerTier',
      label: '客户分层',
      valueType: 'enum',
      cardinality: 'single',
      lifecycle: 'active',
      version: 1,
      capabilities: { filter: true, sort: true, group: true },
      options: [{ value: 'strategic', label: '战略客户', active: true }],
    },
  ],
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

function createFetcher() {
  const calls: Array<{ url: string; method: string; body: unknown }> = []
  const fetcher: FieldsFetcher = vi.fn(async (input, init) => {
    const url = String(input)
    const method = (init?.method ?? 'GET').toUpperCase()
    let body: unknown
    if (typeof init?.body === 'string' && init.body) body = JSON.parse(init.body)
    calls.push({ url, method, body })
    if (url.startsWith('/api/v1/status-scheme')) {
      if (method === 'PUT') {
        const patch = body as Record<string, unknown>
        return json({
          ...statusScheme,
          ...patch,
          version: statusScheme.version + 1,
        })
      }
      return json(statusScheme)
    }
    if (url.startsWith('/api/v1/field-access')) {
      if (method === 'PUT') {
        const patch = body as Record<string, unknown>
        return json({ ...fieldAccess, ...patch, version: fieldAccess.version + 1 })
      }
      return json(fieldAccess)
    }
    if (url.startsWith('/api/v1/fields') || url.startsWith('/api/v1/task-types')) {
      return json(fields)
    }
    if (url.startsWith('/api/v1/labels')) {
      return json({
        labels: [
          {
            id: 'lbl-1',
            name: '紧急',
            colorToken: 'rose',
            lifecycle: 'active',
            version: 1,
            taskCount: 2,
          },
        ],
      })
    }
    return json({})
  })
  return { fetcher, calls }
}

describe('TaskSettingsView', () => {
  it('renders field, status scheme and access sections with mock endpoint data', async () => {
    const { fetcher } = createFetcher()
    render(<TaskSettingsView fetcher={fetcher} />)

    expect(await screen.findByTestId('task-settings-view')).toBeTruthy()
    expect(await screen.findByText('任务属性字典')).toBeTruthy()
    await waitFor(() => {
      expect(document.querySelector('[data-field-row="customerTier"]')?.textContent).toContain(
        '客户分层',
      )
    })
    expect(await screen.findByText('标签字典')).toBeTruthy()
    expect((await screen.findAllByText('紧急')).length).toBeGreaterThan(0)
    expect(document.querySelector('[data-status-scheme-designer="true"]')).toBeTruthy()
    expect(document.querySelector('[data-field-access-matrix="true"]')).toBeTruthy()
    expect(screen.getAllByText('待处理').length).toBeGreaterThan(0)
    expect(document.querySelector('[data-testid="settings-body"]')?.textContent).toContain(
      '保存权限配置',
    )
  })

  it('saves status scheme and access matrix through their contracts', async () => {
    const { fetcher, calls } = createFetcher()
    render(<TaskSettingsView fetcher={fetcher} />)

    await waitFor(() => {
      expect(document.querySelector('[data-field-row="customerTier"]')).toBeTruthy()
    })
    fireEvent.click(screen.getByRole('button', { name: '保存方案' }))
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/v1/status-scheme')).toBe(
        true,
      )
    })
    const schemeCall = calls.find(
      (call) => call.method === 'PUT' && call.url === '/api/v1/status-scheme',
    )
    expect(schemeCall?.body).toMatchObject({
      expectedVersion: 3,
      defaultStatus: 'todo',
    })

    fireEvent.click(screen.getByRole('button', { name: '保存权限配置' }))
    await waitFor(() => {
      expect(calls.some((call) => call.method === 'PUT' && call.url === '/api/v1/field-access')).toBe(
        true,
      )
    })
    const accessCall = calls.find(
      (call) => call.method === 'PUT' && call.url === '/api/v1/field-access',
    )
    expect(accessCall?.body).toMatchObject({
      expectedVersion: 2,
      rules: {
        customerTier: {
          admin: { access: 'write' },
          member: { access: 'read' },
        },
      },
    })
  })

  it('preserves the page shell and offers retry when loading fails', async () => {
    const fetcher: FieldsFetcher = vi.fn(async () =>
      json({ message: '后台暂不可用' }, 503),
    )
    render(<TaskSettingsView fetcher={fetcher} />)

    await waitFor(() => {
      expect(document.querySelector('.async-state--error')).toBeTruthy()
    })
    expect(screen.getByTestId('settings-header')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重试' })).toBeTruthy()
  })
})
