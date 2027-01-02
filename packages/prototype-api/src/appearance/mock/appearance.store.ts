import type { PrototypeStore } from '../../shared/prototype-store.js'
import { asRecord } from '../../shared/domain.js'

export class AppearanceStore {
  constructor(private readonly store: PrototypeStore) {}

  get(): Record<string, unknown> {
    const settings = this.store.config.appearance
    const navigation = asRecord(this.store.config.navigation)
    return {
      theme: settings.theme,
      mode: settings.colorMode,
      colorMode: settings.colorMode,
      density: settings.density,
      sidebarCollapsed: settings.sidebarCollapsed,
      accent: settings.accent,
      radius: settings.radius,
      navigation: {
        theme: settings.theme,
        colorMode: settings.colorMode,
        density: settings.density,
        sidebarCollapsed: settings.sidebarCollapsed,
        accent: settings.accent,
        radius: settings.radius,
        ...navigation,
      },
      updatedAt:
        typeof (this.store.config as unknown as Record<string, unknown>).appearanceUpdatedAt === 'string'
          ? (this.store.config as unknown as Record<string, unknown>).appearanceUpdatedAt
          : '2027-01-02T01:00:00.000Z',
    }
  }

  update(body: Record<string, unknown>): Record<string, unknown> {
    const settings = this.store.config.appearance
    const navigation = asRecord(body.navigation)
    const theme = body.theme ?? navigation.theme
    const mode = body.mode ?? body.colorMode ?? navigation.mode ?? navigation.colorMode
    const density = body.density ?? navigation.density
    const sidebarCollapsed = body.sidebarCollapsed ?? navigation.sidebarCollapsed
    const accent = body.accent ?? navigation.accent
    const radius = body.radius ?? navigation.radius

    if (typeof theme === 'string' && theme.trim()) settings.theme = theme.trim()
    if (mode === 'light' || mode === 'dark' || mode === 'system') settings.colorMode = mode
    if (density === 'comfortable' || density === 'compact') settings.density = density
    if (typeof sidebarCollapsed === 'boolean') settings.sidebarCollapsed = sidebarCollapsed
    if (typeof accent === 'string' && accent.trim()) settings.accent = accent.trim()
    if (typeof radius === 'number' && Number.isFinite(radius)) settings.radius = radius
    this.store.config.navigation = {
      ...asRecord(this.store.config.navigation),
      ...navigation,
    }
    ;(this.store.config as unknown as Record<string, unknown>).appearanceUpdatedAt =
      this.store.now()
    return this.get()
  }
}
