// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createPrototypeHarness } from './harness.js'

describe('prototype-api work management', () => {
  it('persists writes in one process and restores seed in a new instance', async () => {
    const harness = createPrototypeHarness()
    const before = await harness.request('GET', '/api/v1/appearance')
    const updated = await harness.request('PATCH', '/api/v1/appearance', {
      body: { theme: 'ocean', mode: 'dark', navigation: { mode: 'rail' } },
    })
    expect(updated.theme).toBe('ocean')
    expect(updated.navigation.mode).toBe('rail')
    expect((await harness.request('GET', '/api/v1/appearance')).theme).toBe('ocean')

    const second = createPrototypeHarness()
    expect((await second.request('GET', '/api/v1/appearance')).theme).toBe(before.theme)
  })

  it('runs task create, update, labels, move, query and milestone flow consistently', async () => {
    const harness = createPrototypeHarness()
    const created = await harness.request('POST', '/api/v1/tasks', {
      body: {
        title: '端到端 Mock 任务',
        projectId: 'proj-default',
        priority: 'high',
        dueDate: '2027-01-08',
      },
    })
    const taskId = created.task.id as string
    expect(taskId).toBeTruthy()

    const updated = await harness.request('PATCH', `/api/v1/tasks/${taskId}`, {
      body: {
        expectedVersion: 1,
        description: '验证写后读取',
        data: { customerTier: 'strategic' },
      },
    })
    expect(updated.task.version).toBe(2)
    expect(updated.task.description).toBe('验证写后读取')

    const labels = await harness.request('GET', '/api/v1/labels')
    const labelId = labels.labels[0].id as string
    const labelled = await harness.request('PUT', `/api/v1/tasks/${taskId}/labels`, {
      body: { labelIds: [labelId] },
    })
    expect(labelled.labelIds).toEqual([labelId])

    const moved = await harness.request('POST', '/api/v1/tasks/commands', {
      body: {
        type: 'task.move',
        taskId,
        targetColumnKey: 'active',
        expectedVersion: 3,
      },
    })
    expect(moved.ok).toBe(true)
    expect(moved.statusCategory).toBe('active')

    await expect(
      harness.request('POST', '/api/v1/tasks/commands', {
        body: {
          type: 'task.move',
          taskId,
          targetColumnKey: 'done',
          expectedVersion: 3,
        },
      }),
    ).rejects.toThrow()

    const queried = await harness.request('POST', '/api/v1/tasks/query', {
      body: {
        filter: {
          kind: 'group',
          op: 'and',
          children: [
            { kind: 'cond', fieldId: 'projectId', op: 'eq', value: 'proj-default' },
            { kind: 'cond', fieldId: 'assigneeId', op: 'eq', value: 'currentUser' },
          ],
        },
        sort: [{ fieldId: 'updatedAt', direction: 'desc' }],
      },
    })
    expect(queried.rows.some((row: any) => row.id === taskId)).toBe(false)

    const detail = await harness.request('GET', `/api/v1/tasks/${taskId}`)
    expect(detail.task.labelIds).toEqual([labelId])

    const milestones = await harness.request('GET', '/api/v1/milestones?projectId=proj-default')
    expect(milestones.milestones).toHaveLength(0)
    const milestone = await harness.request('POST', '/api/v1/milestones', {
      body: {
        title: '发布验收',
        projectId: 'proj-default',
        targetDate: '2027-01-20',
      },
    })
    const milestoneId = milestone.milestone.id as string
    const linked = await harness.request('POST', `/api/v1/milestones/${milestoneId}/tasks`, {
      body: { taskId, required: true, primary: true, expectedVersion: 1 },
    })
    expect(linked.milestone.summary.totalCount).toBe(1)
    expect(linked.link.primary).toBe(true)
    const tasks = await harness.request('GET', `/api/v1/milestones/${milestoneId}/tasks`)
    expect(tasks.rows).toHaveLength(1)
    expect(tasks.rows[0].milestoneLink.primary).toBe(true)
  })

  it('supports saved query execution, navigation and project members', async () => {
    const harness = createPrototypeHarness()
    const queries = await harness.request('GET', '/api/v1/saved-queries')
    const executed = await harness.request(
      'POST',
      `/api/v1/saved-queries/${queries.savedQueries[0].id}/execute`,
      { body: { limit: 5 } },
    )
    expect(Array.isArray(executed.rows)).toBe(true)

    const created = await harness.request('POST', '/api/v1/navigation', {
      body: {
        kind: 'savedQuery',
        refId: queries.savedQueries[0].id,
        title: '重点任务',
      },
    })
    expect((await harness.request('GET', '/api/v1/navigation')).entries).toEqual(
      expect.arrayContaining([expect.objectContaining({ id: created.entry.id })]),
    )

    const dimensions = await harness.request(
      'GET',
      '/api/v1/navigation/dimension-values?fieldId=customerTier',
    )
    expect(dimensions.fieldId).toBe('customerTier')
    expect(Array.isArray(dimensions.groups)).toBe(true)
  })

  it('returns deterministic not-found and validation errors', async () => {
    const harness = createPrototypeHarness()
    await expect(harness.request('GET', '/api/v1/tasks/not-exist')).rejects.toThrow()
    await expect(
      harness.request('POST', '/api/v1/tasks', { body: { title: '   ' } }),
    ).rejects.toThrow()
  })
})
