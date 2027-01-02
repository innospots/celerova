// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createPrototypeHarness } from './harness.js'

describe('prototype-api collaboration, notifications, review and runs', () => {
  it('keeps comments, activity, watchers and relations in one task store', async () => {
    const harness = createPrototypeHarness()
    const tasks = await harness.request('GET', '/api/v1/tasks?limit=5')
    const taskId = tasks.rows[0].id as string
    const comment = await harness.request('POST', `/api/v1/tasks/${taskId}/comments`, {
      body: { body: '原型协作评论', mentionPrincipalIds: ['u-1'] },
    })
    const spec = `@${'u-1'}（王梓涵）`
    const commentId = comment.comment.id as string
    const list = await harness.request('GET', `/api/v1/tasks/${taskId}/comments`)
    expect(JSON.stringify(list)).toContain(commentId)
    await harness.request('PATCH', `/api/v1/tasks/${taskId}/comments/${commentId}`, {
      body: { expectedVersion: 1, body: '已修改的评论' },
    })
    const history = await harness.request(
      'GET',
      `/api/v1/tasks/${taskId}/comments/${commentId}/history`,
    )
    expect(history.revisions).toHaveLength(1)

    const watched = await harness.request('POST', `/api/v1/tasks/${taskId}/watch`)
    expect(watched.watching).toBe(true)
    const watchers = await harness.request('GET', `/api/v1/tasks/${taskId}/watchers`)
    expect(watchers.watchers.length).toBeGreaterThan(0)
    expect(watchers.isWatching).toBe(true)

    const activity = await harness.request('GET', `/api/v1/tasks/${taskId}/activity`)
    expect(activity.activities.some((entry: any) => entry.kind === 'comment.created')).toBe(true)

    const otherTask = tasks.rows.find((row: any) => row.id !== taskId).id as string
    const relation = await harness.request('POST', `/api/v1/tasks/${taskId}/relations`, {
      body: { targetTaskId: otherTask, type: 'blocks' },
    })
    expect(relation.created).toBe(true)
    const relations = await harness.request('GET', `/api/v1/tasks/${taskId}/relations`)
    expect(
      relations.relations.some(
        (row: any) => row.relationId === relation.relation.relationId,
      ),
    ).toBe(true)
    void spec
  })

  it('persists notification reads, snoozes and preferences', async () => {
    const harness = createPrototypeHarness()
    const initial = await harness.request('GET', '/api/v1/notifications?limit=10&includeSnoozed=true')
    expect(initial.notifications.length).toBeGreaterThan(0)
    expect(new Set(initial.notifications.map((row: any) => row.kind))).toEqual(
      new Set(['mention', 'feedback', 'review', 'overdue_blocked', 'failure']),
    )
    const notification = initial.notifications.find((row: any) => !row.read)
    const patched = await harness.request('PATCH', `/api/v1/notifications/${notification.id}`, {
      body: { action: 'snooze', snoozePreset: '1h' },
    })
    expect(patched.notification.snoozedUntil).toBeTruthy()
    const hidden = await harness.request('GET', '/api/v1/notifications?limit=20')
    expect(hidden.notifications.some((row: any) => row.id === notification.id)).toBe(false)
    const included = await harness.request('GET', '/api/v1/notifications?limit=20&includeSnoozed=true')
    expect(included.notifications.some((row: any) => row.id === notification.id)).toBe(true)

    const batch = await harness.request('POST', '/api/v1/notifications/read', {
      body: { all: true },
    })
    expect(batch.ok).toBe(true)
    const counts = await harness.request('GET', '/api/v1/notifications')
    expect(counts.counts.all.unread).toBe(0)

    const preferences = await harness.request('PUT', '/api/v1/notifications/preferences', {
      body: { preferences: { mention: false, failure: false } },
    })
    expect(preferences.preferences.mention).toBe(false)
    expect(preferences.preferences.failure).toBe(false)
    const saved = await harness.request('GET', '/api/v1/notifications/preferences')
    expect(saved.preferences.mention).toBe(false)
    await expect(
      harness.request('PUT', '/api/v1/notifications/preferences', {
        body: { preferences: { badKey: true } },
      }),
    ).rejects.toThrow()
  })

  it('creates artifacts and reviews then transitions review status', async () => {
    const harness = createPrototypeHarness()
    const taskId = (await harness.request('GET', '/api/v1/tasks?limit=1')).rows[0].id as string
    const artifact = await harness.request('POST', `/api/v1/tasks/${taskId}/artifacts`, {
      body: { title: '演示交付物', summary: '已验证', links: ['/tasks/board'] },
    })
    const review = await harness.request('POST', `/api/v1/tasks/${taskId}/reviews`, {
      body: { artifactId: artifact.artifact.id, criteria: '检查交付物' },
    })
    const updated = await harness.request(
      'PATCH',
      `/api/v1/tasks/${taskId}/reviews/${review.review.id}`,
      { body: { status: 'approved', reviewNote: '通过' } },
    )
    expect(updated.review.status).toBe('approved')
    expect((await harness.request('GET', `/api/v1/tasks/${taskId}/reviews`)).reviews).toHaveLength(1)
    expect(
      (await harness.request('GET', `/api/v1/tasks/${taskId}`)).task.statusCategory,
    ).toBe('done')
  })

  it('creates and supersedes pending reviews when artifacts request review together', async () => {
    const harness = createPrototypeHarness()
    const taskId = (
      await harness.request('GET', '/api/v1/tasks?statusId=active&limit=1')
    ).rows[0].id as string
    const first = await harness.request('POST', `/api/v1/tasks/${taskId}/artifacts`, {
      body: {
        title: '送审交付 v1',
        submitForReview: true,
        criteria: '首轮验收',
      },
    })
    expect(first.review.status).toBe('pending')

    const second = await harness.request('POST', `/api/v1/tasks/${taskId}/artifacts`, {
      body: {
        title: '送审交付 v2',
        submitForReview: true,
        criteria: '二轮验收',
      },
    })
    expect(second.review.status).toBe('pending')
    const reviews = await harness.request('GET', `/api/v1/tasks/${taskId}/reviews`)
    expect(reviews.reviews).toHaveLength(2)
    expect(
      reviews.reviews.find((review: any) => review.id === first.review.id).status,
    ).toBe('withdrawn')
  })

  it('pins saved queries and dimensions from minimal payloads without duplicates', async () => {
    const harness = createPrototypeHarness()
    const saved = await harness.request('POST', '/api/v1/saved-queries', {
      body: { name: '原型固定视图', share: 'personal' },
    })
    const firstPin = await harness.request('POST', '/api/v1/navigation', {
      body: { kind: 'savedQuery', refId: saved.savedQuery.id },
    })
    expect(firstPin.created).toBe(true)
    expect(firstPin.entry.title).toBe('原型固定视图')

    const repeatedPin = await harness.request('POST', '/api/v1/navigation', {
      body: { kind: 'savedQuery', refId: saved.savedQuery.id },
    })
    expect(repeatedPin.created).toBe(false)

    const dimensionPin = await harness.request('POST', '/api/v1/navigation', {
      body: { kind: 'dimension', fieldId: 'statusCategory' },
    })
    expect(dimensionPin.entry.title).toBe('状态类别')

    const navigation = await harness.request('GET', '/api/v1/navigation')
    const savedPins = navigation.entries.filter(
      (entry: any) => entry.kind === 'savedQuery' && entry.refId === saved.savedQuery.id,
    )
    expect(savedPins).toHaveLength(1)
    expect(savedPins[0]).toMatchObject({
      resolvedLabel: '原型固定视图',
      broken: false,
    })
  })

  it('covers agent token one-time value, revocation and run lifecycle', async () => {
    const harness = createPrototypeHarness()
    const profiles = await harness.request('GET', '/api/v1/agent-profiles')
    const profileId = profiles.profiles[0].id as string
    const createdToken = await harness.request('POST', `/api/v1/agent-profiles/${profileId}/tokens`, {
      body: { name: 'E2E Token' },
    })
    expect(createdToken.tokenValue).toMatch(/^cvp_/)
    const tokens = await harness.request('GET', `/api/v1/agent-profiles/${profileId}/tokens`)
    expect(tokens.tokens[0].tokenValue).toBeUndefined()

    const taskId = (await harness.request('GET', '/api/v1/tasks?limit=1')).rows[0].id as string
    const started = await harness.request('POST', `/api/v1/tasks/${taskId}/runs`, {
      body: { agentProfileId: profileId },
    })
    const runId = started.run.id as string
    const claimed = await harness.request('POST', `/api/v1/runs/${runId}/claim`, {
      body: { tokenValue: createdToken.tokenValue, ttlSeconds: 60 },
    })
    expect(claimed.leaseToken).toBeTruthy()
    await harness.request('POST', `/api/v1/runs/${runId}/heartbeat`, {
      body: { leaseToken: claimed.leaseToken, progress: 55, message: '执行中' },
    })
    await harness.request('POST', `/api/v1/runs/${runId}/events`, {
      body: { eventId: 'evt-test-1', type: 'log', message: '步骤完成' },
    })
    const report = await harness.request('POST', `/api/v1/runs/${runId}/report`, {
      body: {
        status: 'succeeded',
        summary: '运行完成',
        progress: 100,
        requestReview: true,
        artifact: { title: '运行报告', summary: '交付完成' },
      },
    })
    expect(report.run.status).toBe('succeeded')
    expect(report.artifact.id).toBeTruthy()

    const secondRun = await harness.request('POST', `/api/v1/tasks/${taskId}/runs`, {
      body: { agentProfileId: profileId },
    })
    await harness.request('POST', `/api/v1/runs/${secondRun.run.id}/control`, {
      body: { action: 'cancel', reason: '用户取消' },
    })
    const retried = await harness.request('POST', `/api/v1/runs/${secondRun.run.id}/control`, {
      body: { action: 'retry' },
    })
    expect(retried.run.status).toBe('queued')

    await harness.request('DELETE', `/api/v1/bot-tokens/${createdToken.token.id}`)
    await expect(
      harness.request('POST', '/api/v1/agent/runs/claim', {
        body: { tokenValue: createdToken.tokenValue },
      }),
    ).rejects.toThrow()
  })

  it('updates status scheme and field access matrix', async () => {
    const harness = createPrototypeHarness()
    const scheme = await harness.request('GET', '/api/v1/status-scheme')
    const updated = await harness.request('PUT', '/api/v1/status-scheme', {
      body: {
        expectedVersion: scheme.version,
        statuses: [
          { id: 'todo', name: '待处理', category: 'todo', enabled: true },
          { id: 'done', name: '完成', category: 'done', enabled: true },
        ],
        transitions: [{ from: 'todo', to: 'done', enabled: true, requiredFields: [] }],
        defaultStatus: 'todo',
      },
    })
    expect(updated.statuses).toHaveLength(2)

    const access = await harness.request('GET', '/api/v1/field-access')
    const matrix = await harness.request('PUT', '/api/v1/field-access', {
      body: {
        expectedVersion: access.version,
        rules: {
          customerTier: {
            admin: { access: 'write' },
            member: { access: 'read' },
            viewer: { access: 'hidden' },
          },
        },
      },
    })
    expect(matrix.rules.customerTier.viewer.access).toBe('hidden')
  })
})
