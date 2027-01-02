// @vitest-environment node

import { ConflictError, ValidationError } from '@comlino/base'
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

async function createTask(
  harness: ReturnType<typeof createPrototypeHarness>,
  title: string,
  statusId = 'todo',
): Promise<string> {
  const created = await harness.request('POST', '/api/v1/tasks', {
    body: { title, projectId: 'proj-default', statusId },
  })
  return String(created.task.id)
}

describe('prototype-api milestone behavior', () => {
  it('supports lifecycle transitions, achievement snapshots, reopen and archive', async () => {
    const harness = createPrototypeHarness()
    const firstTaskId = await createTask(harness, '已完成任务 A', 'done')
    const secondTaskId = await createTask(harness, '已完成任务 B', 'done')
    const created = await harness.request('POST', '/api/v1/milestones', {
      body: {
        title: '发布验收',
        projectId: 'proj-default',
        targetDate: '2027-01-20',
        acceptanceCriteria: '交付与验收通过',
      },
    })
    const milestoneId = String(created.milestone.id)
    expect(created.milestone.lifecycle).toBe('not_started')
    expect(created.milestone.version).toBe(1)

    const linked = await harness.request('POST', `/api/v1/milestones/${milestoneId}/tasks`, {
      body: {
        taskIds: [firstTaskId, secondTaskId],
        primary: true,
        expectedVersion: 1,
      },
    })
    expect(linked.milestone.lifecycle).toBe('active')
    expect(linked.milestone.version).toBe(2)
    expect(linked.milestone.summary.totalCount).toBe(2)
    expect(linked.milestone.summary.remainingRequiredCount).toBe(0)

    const achieved = await harness.request('PATCH', `/api/v1/milestones/${milestoneId}`, {
      body: { expectedVersion: 2, lifecycle: 'achieved' },
    })
    expect(achieved.milestone.lifecycle).toBe('achieved')
    expect(achieved.milestone.acceptanceVersion).toBe(1)
    expect(achieved.milestone.acceptanceSnapshot).toMatchObject({
      acceptanceVersion: 1,
      achievedBy: 'u-1',
      taskIds: [firstTaskId, secondTaskId],
    })

    const locked = await capture(
      harness.request('POST', `/api/v1/milestones/${milestoneId}/tasks`, {
        body: { taskId: firstTaskId, expectedVersion: achieved.milestone.version },
      }),
    )
    expect(locked).toBeInstanceOf(ValidationError)
    expect((locked as ValidationError).details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'milestone_achieved_locked' }),
      ]),
    )

    const reopened = await harness.request('PATCH', `/api/v1/milestones/${milestoneId}`, {
      body: { expectedVersion: achieved.milestone.version, lifecycle: 'active' },
    })
    expect(reopened.milestone.lifecycle).toBe('active')
    expect(reopened.milestone.acceptanceVersion).toBe(2)
    expect(reopened.milestone.acceptanceSnapshot).toBeNull()

    const archived = await harness.request('DELETE', `/api/v1/milestones/${milestoneId}`, {
      body: { expectedVersion: reopened.milestone.version },
    })
    expect(archived.milestone.archivedAt).toBeTruthy()
    expect(
      (await harness.request('GET', `/api/v1/tasks/${firstTaskId}`)).task.archivedAt,
    ).toBeNull()
    const activeList = await harness.request('GET', '/api/v1/milestones?projectId=proj-default')
    expect(activeList.milestones.map((item: any) => item.id)).not.toContain(milestoneId)
    const archivedList = await harness.request(
      'GET',
      '/api/v1/milestones?projectId=proj-default&includeArchived=true',
    )
    expect(archivedList.milestones.map((item: any) => item.id)).toContain(milestoneId)
  })

  it('guards required tasks and allows exemption only with a reason', async () => {
    const harness = createPrototypeHarness()
    const openTaskId = await createTask(harness, '待完成任务')
    const canceledTaskId = await createTask(harness, '已取消任务', 'canceled')
    const created = await harness.request('POST', '/api/v1/milestones', {
      body: { title: '范围守卫', projectId: 'proj-default' },
    })
    const milestoneId = String(created.milestone.id)
    const linked = await harness.request('POST', `/api/v1/milestones/${milestoneId}/tasks`, {
      body: { taskIds: [openTaskId, canceledTaskId], expectedVersion: 1 },
    })
    expect(linked.milestone.summary.remainingRequiredCount).toBe(2)
    expect(linked.milestone.summary.unexemptedCanceledCount).toBe(1)

    const blocked = await capture(
      harness.request('PATCH', `/api/v1/milestones/${milestoneId}`, {
        body: { expectedVersion: linked.milestone.version, lifecycle: 'achieved' },
      }),
    )
    expect(blocked).toBeInstanceOf(ValidationError)
    expect((blocked as ValidationError).details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'milestone_required_tasks_unfinished' }),
      ]),
    )

    const missingReason = await capture(
      harness.request(
        'PATCH',
        `/api/v1/milestones/${milestoneId}/tasks/${canceledTaskId}`,
        {
          body: {
            expectedVersion: linked.milestone.version,
            exempted: true,
            exemptReason: ' ',
          },
        },
      ),
    )
    expect(missingReason).toBeInstanceOf(ValidationError)
    expect((missingReason as ValidationError).details).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'exempt_reason_required' })]),
    )

    const exempted = await harness.request(
      'PATCH',
      `/api/v1/milestones/${milestoneId}/tasks/${canceledTaskId}`,
      {
        body: {
          expectedVersion: linked.milestone.version,
          exempted: true,
          exemptReason: '已确认移出发布范围',
        },
      },
    )
    expect(exempted.milestone.summary.remainingRequiredCount).toBe(1)
    expect(exempted.milestone.summary.effectiveTotal).toBe(1)
    expect(exempted.milestone.summary.unexemptedCanceledCount).toBe(0)

    await harness.request('POST', '/api/v1/tasks/commands', {
      body: {
        type: 'task.move',
        taskId: openTaskId,
        targetColumnKey: 'active',
        expectedVersion: 1,
      },
    })
    await harness.request('POST', '/api/v1/tasks/commands', {
      body: {
        type: 'task.move',
        taskId: openTaskId,
        targetColumnKey: 'done',
        expectedVersion: 2,
      },
    })

    const achieved = await harness.request('PATCH', `/api/v1/milestones/${milestoneId}`, {
      body: { expectedVersion: exempted.milestone.version, lifecycle: 'achieved' },
    })
    expect(achieved.milestone.lifecycle).toBe('achieved')
    expect(achieved.milestone.acceptanceSnapshot.taskIds).toEqual(
      expect.arrayContaining([openTaskId, canceledTaskId]),
    )
  })

  it('auto-achieves after required tasks complete and supports quick task creation', async () => {
    const harness = createPrototypeHarness()
    const taskId = await createTask(harness, '自动验收任务')
    const created = await harness.request('POST', '/api/v1/milestones', {
      body: {
        title: '自动达成里程碑',
        projectId: 'proj-default',
        acceptanceMode: 'auto',
      },
    })
    const milestoneId = String(created.milestone.id)
    const linked = await harness.request('POST', `/api/v1/milestones/${milestoneId}/tasks`, {
      body: { taskId, expectedVersion: 1 },
    })
    expect(linked.milestone.lifecycle).toBe('active')

    await harness.request('POST', '/api/v1/tasks/commands', {
      body: {
        type: 'task.move',
        taskId,
        targetColumnKey: 'active',
        expectedVersion: 1,
      },
    })
    await harness.request('POST', '/api/v1/tasks/commands', {
      body: {
        type: 'task.move',
        taskId,
        targetColumnKey: 'done',
        expectedVersion: 2,
      },
    })
    const achieved = await harness.request('GET', `/api/v1/milestones/${milestoneId}`)
    expect(achieved.milestone.lifecycle).toBe('achieved')
    expect(achieved.milestone.acceptanceSnapshot.taskIds).toEqual([taskId])

    const quickMilestone = await harness.request('POST', '/api/v1/milestones', {
      body: { title: '快速创建验证', projectId: 'proj-default' },
    })
    const quickId = String(quickMilestone.milestone.id)
    const quickLinked = await harness.request('POST', `/api/v1/milestones/${quickId}/tasks`, {
      body: {
        newTasks: [{ title: '里程碑内快速任务' }],
        expectedVersion: 1,
      },
    })
    expect(quickLinked.milestone.lifecycle).toBe('active')
    expect(quickLinked.milestone.summary.totalCount).toBe(1)
    const tasks = await harness.request('GET', `/api/v1/milestones/${quickId}/tasks`)
    expect(tasks.rows).toHaveLength(1)
    expect(tasks.rows[0]).toMatchObject({
      title: '里程碑内快速任务',
      milestoneLink: {
        taskId: quickLinked.linkedTaskIds[0],
        required: true,
        primary: false,
      },
    })
  })

  it('enforces optimistic versions, project ownership and unique primary membership', async () => {
    const harness = createPrototypeHarness()
    const taskId = await createTask(harness, '归属验证任务')
    const first = await harness.request('POST', '/api/v1/milestones', {
      body: { title: '里程碑 A', projectId: 'proj-default' },
    })
    const second = await harness.request('POST', '/api/v1/milestones', {
      body: { title: '里程碑 B', projectId: 'proj-default' },
    })
    const firstId = String(first.milestone.id)
    const secondId = String(second.milestone.id)
    await harness.request('POST', `/api/v1/milestones/${firstId}/tasks`, {
      body: { taskId, primary: true, expectedVersion: 1 },
    })
    await harness.request('POST', `/api/v1/milestones/${secondId}/tasks`, {
      body: { taskId, primary: true, expectedVersion: 1 },
    })
    const primaryLinks = harness.store.db.milestone_task.filter(
      (entry) => entry.task_id === taskId && entry.relation_role === 'primary',
    )
    expect(primaryLinks.map((entry) => entry.milestone_id)).toEqual([secondId])

    const stale = await capture(
      harness.request('PATCH', `/api/v1/milestones/${firstId}`, {
        body: { expectedVersion: 1, title: '不应写入' },
      }),
    )
    expect(stale).toBeInstanceOf(ConflictError)
    expect((stale as ConflictError).status.httpStatus).toBe(409)

    const wrongProject = await capture(
      harness.request('POST', `/api/v1/milestones/${firstId}/tasks`, {
        body: {
          taskIds: ['task_d87f8687f7fc4f80'],
          expectedVersion: 2,
        },
      }),
    )
    expect(wrongProject).toBeInstanceOf(ValidationError)
    expect((wrongProject as ValidationError).details).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: expect.stringMatching(/^task_not_in_project:/) }),
      ]),
    )
  })
})
