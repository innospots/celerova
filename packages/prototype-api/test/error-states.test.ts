// @vitest-environment node
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '@comlino/base'
import { describe, expect, it } from 'vitest'
import { createPrototypeHarness } from './harness.js'

async function capture(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected request to fail')
}

describe('prototype-api deterministic error states', () => {
  it('returns real framework errors for not found and validation failures', async () => {
    const harness = createPrototypeHarness()

    const missing = await capture(harness.request('GET', '/api/v1/tasks/not-exist'))
    expect(missing).toBeInstanceOf(NotFoundError)
    expect((missing as NotFoundError).status.httpStatus).toBe(404)

    const invalidTitle = await capture(
      harness.request('POST', '/api/v1/tasks', { body: { title: '   ' } }),
    )
    expect(invalidTitle).toBeInstanceOf(ValidationError)
    expect((invalidTitle as ValidationError).status.httpStatus).toBe(400)

    const invalidPlan = await capture(
      harness.request('POST', '/api/v1/workspace/plan-preview', {
        body: { message: '' },
      }),
    )
    expect(invalidPlan).toBeInstanceOf(ValidationError)
  })

  it('returns a conflict for stale expected versions without mutating state', async () => {
    const harness = createPrototypeHarness()
    const before = await harness.request('GET', '/api/v1/tasks/seed-1')

    const stale = await capture(
      harness.request('PATCH', '/api/v1/tasks/seed-1', {
        body: {
          expectedVersion: Number(before.task.version) + 99,
          description: '不应写入',
        },
      }),
    )
    expect(stale).toBeInstanceOf(ConflictError)
    expect((stale as ConflictError).status.httpStatus).toBe(409)
    expect((await harness.request('GET', '/api/v1/tasks/seed-1')).task.description).toBe(
      before.task.description,
    )
  })

  it('returns an empty result set for the deterministic empty project', async () => {
    const harness = createPrototypeHarness()
    const projects = await harness.request('GET', '/api/v1/projects')
    expect(projects.projects.some((project: any) => project.id === 'proj-empty')).toBe(true)

    const result = await harness.request('POST', '/api/v1/tasks/query', {
      body: {
        filter: {
          kind: 'cond',
          fieldId: 'projectId',
          op: 'eq',
          value: 'proj-empty',
        },
        limit: 20,
      },
    })
    expect(result.rows).toEqual([])
    expect(result.rowCount).toBe(0)
  })

  it('exposes capability flags from the endpoint and covers every route', async () => {
    const harness = createPrototypeHarness()
    const capabilities = await harness.request('GET', '/api/v1/capabilities')
    expect(capabilities.features).toMatchObject({
      proUi: true,
      agentRuns: true,
      customFields: true,
      botTokens: true,
    })
    expect(capabilities.agentRun.statuses).toContain('queued')
    expect(capabilities.caller.principalId).toBe('u-1')

    for (const route of harness.routes) {
      expect(route.handler, `${route.method} ${route.path}`).toBeTypeOf('function')
    }
  })

  it('rejects cross-recipient notification mutation as not found', async () => {
    const harness = createPrototypeHarness()
    const other = await harness.request('GET', '/api/v1/notifications?limit=1', {
      principal: { id: 'u-demo-1', displayName: 'Demo User' },
    })
    const targetId = other.notifications[0].id as string
    const result = await capture(
      harness.request('PATCH', `/api/v1/notifications/${targetId}`, {
        body: { action: 'read' },
      }),
    )
    expect(result).toBeInstanceOf(NotFoundError)
  })
})
