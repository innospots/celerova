// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { createPrototypeHarness } from './harness.js'

describe('prototype-api notifications', () => {
  it('supports category, unread, snoozed and paginated queries', async () => {
    const harness = createPrototypeHarness()
    const all = await harness.request(
      'GET',
      '/api/v1/notifications?limit=100&includeSnoozed=true',
    )
    expect(all.total).toBeGreaterThan(0)
    expect(all.counts.all.total).toBe(all.total)

    const unread = await harness.request(
      'GET',
      '/api/v1/notifications?unread=true&limit=100',
    )
    expect(unread.notifications.every((row: any) => row.read === false)).toBe(true)

    const firstPage = await harness.request(
      'GET',
      '/api/v1/notifications?limit=2&offset=0&includeSnoozed=true',
    )
    const secondPage = await harness.request(
      'GET',
      '/api/v1/notifications?limit=2&offset=2&includeSnoozed=true',
    )
    expect(firstPage.notifications).toHaveLength(2)
    expect(secondPage.notifications).toHaveLength(2)
    expect(firstPage.rows.map((row: any) => row.id)).not.toEqual(
      secondPage.rows.map((row: any) => row.id),
    )
    expect(firstPage.nextCursor).toBe('2')

    const kind = all.notifications[0].kind as string
    const category = await harness.request(
      'GET',
      `/api/v1/notifications?kind=${encodeURIComponent(kind)}&limit=100`,
    )
    expect(category.notifications.length).toBeGreaterThan(0)
    expect(category.notifications.every((row: any) => row.kind === kind)).toBe(true)
  })

  it('keeps read, unread and snooze mutations in the same store', async () => {
    const harness = createPrototypeHarness()
    const initial = await harness.request(
      'GET',
      '/api/v1/notifications?unread=true&limit=20',
    )
    const target = initial.notifications[0]

    const read = await harness.request('PATCH', `/api/v1/notifications/${target.id}`, {
      body: { action: 'read' },
    })
    expect(read.notification.read).toBe(true)
    expect(
      (
        await harness.request(
          'GET',
          '/api/v1/notifications?status=unread&limit=100&includeSnoozed=true',
        )
      ).notifications.some((row: any) => row.id === target.id),
    ).toBe(false)

    const unread = await harness.request('PATCH', `/api/v1/notifications/${target.id}`, {
      body: { action: 'unread' },
    })
    expect(unread.notification.read).toBe(false)

    for (const preset of ['1h', 'tomorrow', 'nextWeek']) {
      const snoozed = await harness.request(
        'PATCH',
        `/api/v1/notifications/${target.id}`,
        { body: { action: 'snooze', snoozePreset: preset } },
      )
      expect(Date.parse(snoozed.notification.snoozedUntil)).toBeGreaterThan(
        Date.parse('2027-01-02T01:00:00.000Z'),
      )
      expect(
        (
          await harness.request('GET', '/api/v1/notifications?limit=100')
        ).notifications.some((row: any) => row.id === target.id),
      ).toBe(false)
      const included = await harness.request(
        'GET',
        '/api/v1/notifications?limit=100&includeSnoozed=true',
      )
      expect(included.notifications.some((row: any) => row.id === target.id)).toBe(true)
    }

    const cleared = await harness.request('PATCH', `/api/v1/notifications/${target.id}`, {
      body: { action: 'unsnooze' },
    })
    expect(cleared.notification.snoozedUntil).toBeNull()

    await expect(
      harness.request('PATCH', `/api/v1/notifications/${target.id}`, {
        body: { action: 'snooze', snoozePreset: 'never' },
      }),
    ).rejects.toThrow()
  })

  it('supports bulk read scopes and persistent preferences', async () => {
    const harness = createPrototypeHarness()
    const all = await harness.request(
      'GET',
      '/api/v1/notifications?limit=100&includeSnoozed=true',
    )
    const category = all.notifications[0].kind as string
    const categoryBefore = await harness.request(
      'GET',
      `/api/v1/notifications?kind=${encodeURIComponent(category)}&limit=100&includeSnoozed=true`,
    )
    const read = await harness.request('POST', '/api/v1/notifications/read', {
      body: { category },
    })
    expect(read.ok).toBe(true)
    expect(read.updated).toBe(categoryBefore.notifications.length)

    const targetIds = all.notifications.slice(0, 2).map((row: any) => row.id)
    const unread = await harness.request('POST', '/api/v1/notifications/read', {
      body: { ids: targetIds, unread: true },
    })
    expect(unread.ok).toBe(true)
    const afterUnread = await harness.request(
      'GET',
      '/api/v1/notifications?limit=100&includeSnoozed=true',
    )
    expect(
      afterUnread.notifications
        .filter((row: any) => targetIds.includes(row.id))
        .every((row: any) => row.read === false),
    ).toBe(true)

    expect(await harness.request('GET', '/api/v1/notifications/preferences')).toEqual({
      preferences: {
        mention: true,
        feedback: true,
        review: true,
        overdue_blocked: true,
        failure: true,
      },
    })
    const updated = await harness.request(
      'PUT',
      '/api/v1/notifications/preferences',
      {
        body: {
          preferences: {
            mention: false,
            feedback: false,
            review: true,
            overdue_blocked: false,
            failure: true,
          },
        },
      },
    )
    expect(updated.preferences).toMatchObject({
      mention: false,
      feedback: false,
      review: true,
      overdue_blocked: false,
      failure: true,
    })
    expect(
      (await harness.request('GET', '/api/v1/notifications/preferences')).preferences,
    ).toEqual(updated.preferences)

    await expect(
      harness.request('POST', '/api/v1/notifications/read', { body: {} }),
    ).rejects.toThrow()
    await expect(
      harness.request('PUT', '/api/v1/notifications/preferences', {
        body: { preferences: { mention: 'yes' } },
      }),
    ).rejects.toThrow()
  })

  it('isolates notifications and preferences by recipient', async () => {
    const harness = createPrototypeHarness()
    const mine = await harness.request('GET', '/api/v1/notifications?limit=100')
    const other = await harness.request('GET', '/api/v1/notifications?limit=100', {
      principal: { id: 'u-demo-1', displayName: 'Demo User' },
    })
    expect(mine.notifications.length).toBeGreaterThan(0)
    expect(other.notifications.length).toBeGreaterThan(0)
    expect(
      mine.notifications.some((row: any) =>
        other.notifications.some((otherRow: any) => otherRow.id === row.id),
      ),
    ).toBe(false)

    await harness.request('PUT', '/api/v1/notifications/preferences', {
      body: { preferences: { failure: false } },
    })
    expect(
      (
        await harness.request('GET', '/api/v1/notifications/preferences', {
          principal: { id: 'u-demo-1', displayName: 'Demo User' },
        })
      ).preferences.failure,
    ).toBe(true)
  })
})
