import { useRendererOptional } from '@pactor-app/runtime'
import { useMemo } from 'react'

function scalar(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return null
}

export function useRouteQuery(): URLSearchParams {
  const renderer = useRendererOptional()
  const runtimeQuery = renderer?.context.route.query
  return useMemo(() => {
    if (runtimeQuery) {
      const params = new URLSearchParams()
      for (const [key, value] of Object.entries(runtimeQuery)) {
        if (Array.isArray(value)) {
          for (const item of value) {
            const next = scalar(item)
            if (next !== null) params.append(key, next)
          }
        } else {
          const next = scalar(value)
          if (next !== null) params.set(key, next)
        }
      }
      if ([...params.keys()].length > 0) return params
    }
    return typeof window === 'undefined'
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search)
  }, [runtimeQuery])
}

export function useConsoleNavigate(): (to: string) => void {
  const renderer = useRendererOptional()
  return renderer?.context.route.navigate ?? ((to: string) => {
    if (typeof window !== 'undefined') window.location.assign(to)
  })
}
