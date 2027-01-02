import { useCallback, useEffect, useMemo, useState } from 'react'
import { useConsoleApi } from '../api/runtime-context'

export interface ConsoleAppearance {
  theme: string
  colorMode: 'light' | 'dark' | 'system'
  density: 'comfortable' | 'compact'
  sidebarCollapsed: boolean
  accent: string
  radius: number
  navigation: Record<string, unknown>
  updatedAt?: string
}

export const DEFAULT_CONSOLE_APPEARANCE: ConsoleAppearance = {
  theme: 'qing-hui',
  colorMode: 'light',
  density: 'comfortable',
  sidebarCollapsed: false,
  accent: 'violet',
  radius: 12,
  navigation: {
    mode: 'expanded',
    showProjectShortcuts: true,
    showUnreadBadge: true,
  },
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asString(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

export function normalizeAppearance(value: unknown): ConsoleAppearance {
  const record =
    value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const colorMode = record.colorMode ?? record.mode
  const density = record.density
  return {
    theme: asString(record.theme, DEFAULT_CONSOLE_APPEARANCE.theme),
    colorMode:
      colorMode === 'dark' || colorMode === 'system' || colorMode === 'light'
        ? colorMode
        : DEFAULT_CONSOLE_APPEARANCE.colorMode,
    density:
      density === 'compact' || density === 'comfortable'
        ? density
        : DEFAULT_CONSOLE_APPEARANCE.density,
    sidebarCollapsed: asBoolean(
      record.sidebarCollapsed,
      DEFAULT_CONSOLE_APPEARANCE.sidebarCollapsed,
    ),
    accent: asString(record.accent, DEFAULT_CONSOLE_APPEARANCE.accent),
    radius:
      typeof record.radius === 'number' && Number.isFinite(record.radius)
        ? record.radius
        : DEFAULT_CONSOLE_APPEARANCE.radius,
    navigation:
      record.navigation && typeof record.navigation === 'object'
        ? (record.navigation as Record<string, unknown>)
        : DEFAULT_CONSOLE_APPEARANCE.navigation,
    ...(typeof record.updatedAt === 'string' ? { updatedAt: record.updatedAt } : {}),
  }
}

const ACCENT_COLORS: Record<string, { primary: string; foreground: string; ring: string }> = {
  violet: { primary: '#5b4b8a', foreground: '#faf8ff', ring: '#8876b8' },
  blue: { primary: '#3271ae', foreground: '#f7fbff', ring: '#6d9bc7' },
  green: { primary: '#47715b', foreground: '#f7fcf9', ring: '#7aa08b' },
  amber: { primary: '#9a6d2f', foreground: '#fffaf0', ring: '#c49a63' },
  rose: { primary: '#9a4d60', foreground: '#fff8fa', ring: '#c27f90' },
  slate: { primary: '#536b7f', foreground: '#f8fafc', ring: '#879bab' },
}

export function applyConsoleAppearance(appearance: ConsoleAppearance): void {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const color =
    appearance.colorMode === 'system'
      ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : appearance.colorMode
  root.dataset.celerovaTheme = appearance.theme
  root.dataset.celerovaMode = appearance.colorMode
  root.dataset.pactorTheme = color
  root.dataset.celerovaDensity = appearance.density
  root.dataset.sidebarCollapsed = String(appearance.sidebarCollapsed)
  root.style.setProperty('--celerova-radius', `${appearance.radius}px`)
  const accent = ACCENT_COLORS[appearance.accent] ?? ACCENT_COLORS.violet!
  root.style.setProperty('--celerova-accent', accent.primary)
  root.style.setProperty('--celerova-accent-foreground', accent.foreground)
  root.style.setProperty('--celerova-accent-ring', accent.ring)
}

export function useConsoleAppearance() {
  const api = useConsoleApi()
  const [appearance, setAppearance] = useState<ConsoleAppearance>(DEFAULT_CONSOLE_APPEARANCE)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    try {
      const value = await api.appearance.get()
      const next = normalizeAppearance(value)
      setAppearance(next)
      setError(null)
      return next
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
      return null
    } finally {
      setLoading(false)
    }
  }, [api])

  useEffect(() => {
    void reload()
  }, [reload])

  useEffect(() => {
    const onChanged = () => {
      void reload()
    }
    window.addEventListener('celerova:appearance-changed', onChanged)
    return () => window.removeEventListener('celerova:appearance-changed', onChanged)
  }, [reload])

  useEffect(() => {
    applyConsoleAppearance(appearance)
  }, [appearance])

  return useMemo(
    () => ({ appearance, loading, error, setAppearance, reload }),
    [appearance, error, loading, reload],
  )
}
