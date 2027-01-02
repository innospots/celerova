import { useEffect, useState } from 'react'
import { useConsoleApi } from '../api/runtime-context'

function unreadCountOf(value: unknown): number {
  if (!value || typeof value !== 'object') return 0
  const counts = (value as { counts?: unknown }).counts
  if (!counts || typeof counts !== 'object') return 0
  const all = (counts as { all?: unknown }).all
  if (!all || typeof all !== 'object') return 0
  const unread = (all as { unread?: unknown }).unread
  return typeof unread === 'number' && Number.isFinite(unread) ? unread : 0
}

export function useUnreadNotificationCount(): number {
  const api = useConsoleApi()
  const [count, setCount] = useState(0)

  useEffect(() => {
    let active = true
    const load = () => {
      void api.notifications
        .list({ limit: 1 })
        .then((value) => {
          if (active) setCount(unreadCountOf(value))
        })
        .catch(() => undefined)
    }
    load()
    window.addEventListener('celerova:notifications-changed', load)
    window.addEventListener('focus', load)
    return () => {
      active = false
      window.removeEventListener('celerova:notifications-changed', load)
      window.removeEventListener('focus', load)
    }
  }, [api])

  return count
}
