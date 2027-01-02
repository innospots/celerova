import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Navigation, type NavigationUserMenuConfig } from '@pactor-app/ui'
import {
  useConsoleAppearance,
  useUnreadNotificationCount,
} from '@celerova/console/client'
import { portalTransport } from './http-adapter.js'

interface SessionNavItem {
  id?: string
  key?: string
  path?: string
  label?: string
  title?: string
  icon?: string
  disabled?: boolean
  hidden?: boolean
  visible?: boolean
  children?: SessionNavItem[]
}

interface SessionUser {
  id?: string
  name?: string
  displayName?: string
  username?: string
  email?: string
}

interface CelerovaNavigationProps {
  items?: SessionNavItem[]
  user?: SessionUser
  brandTitle?: string
  className?: string
  onNavigate?: (route: string) => void
  children?: ReactNode
}

type NavigationItems = NonNullable<ComponentProps<typeof Navigation>['items']>
type NavigationSettings = NonNullable<ComponentProps<typeof Navigation>['navigation']>

const NAVIGATION: NavigationSettings = {
  layout: 'rail',
  rail: {
    variant: 'full-height',
    item: { display: 'icon' },
  },
  interaction: {
    trigger: 'hover',
    behavior: 'expand-primary',
    openDelay: 120,
    closeDelay: 220,
    overlay: { size: 'md' },
  },
  primaryPanel: {
    width: '264px',
    item: { display: 'icon-label', direction: 'vertical' },
  },
  secondaryPanel: {
    variant: 'full-height',
    width: '280px',
    presentation: 'tree',
  },
  appearance: {
    activeStyle: 'soft',
    density: 'normal',
    iconScope: 'all',
    background: 'surface',
  },
  responsive: {
    mobile: 'drawer',
    tablet: true,
  },
}

const ACCOUNT_ITEMS = [
  { label: '个人中心', value: '/account', icon: 'user-round' },
  { label: '登录会话', value: '/account/sessions', icon: 'history' },
  { label: '外观与主题', value: '/settings/themes', icon: 'palette' },
  { label: '配置中心', value: '/tasks/settings', icon: 'settings' },
] as const

function routeOf(item: SessionNavItem): string | undefined {
  if (item.path?.startsWith('/')) return item.path
  if (item.key?.startsWith('/')) return item.key
  return undefined
}

function itemId(item: SessionNavItem, route: string | undefined): string | undefined {
  return item.id ?? item.key ?? route ?? item.title ?? item.label
}

function firstLeafRoute(item: SessionNavItem): string | undefined {
  const direct = routeOf(item)
  if (direct !== undefined) return direct
  for (const child of item.children ?? []) {
    const found = firstLeafRoute(child)
    if (found !== undefined) return found
  }
  return undefined
}

function toNavigationItems(
  items: SessionNavItem[],
  unreadCount: number,
): NavigationItems {
  return items.flatMap((item) => {
    if (item.hidden === true || item.visible === false) return []
    const route = routeOf(item)
    const children =
      item.children && item.children.length > 0
        ? toNavigationItems(item.children, unreadCount)
        : undefined
    const id = itemId(item, route)
    if (!id) return []
    const hasChildren = Boolean(children?.length)
    if (!route && !hasChildren) return []
    const label = item.title ?? item.label ?? id
    const defaultRoute = hasChildren ? firstLeafRoute(item) : undefined
    const unreadBadge =
      unreadCount > 0 && (route === '/messages' || id === 'messages')
        ? { badge: unreadCount, badgeLabel: `${unreadCount} 条未读消息` }
        : {}
    return [
      {
        id,
        type: hasChildren ? 'module' : 'item',
        label,
        shortLabel: label,
        ...(item.icon !== undefined ? { icon: item.icon } : {}),
        ...(route !== undefined && !hasChildren ? { route } : {}),
        ...(defaultRoute !== undefined ? { defaultRoute } : {}),
        ...(item.disabled === true ? { disabled: true } : {}),
        ...(children?.length ? { children } : {}),
        ...unreadBadge,
      },
    ]
  })
}

function brandMark(title: string): ReactNode {
  return (
    <span className="celerova-brand-mark" title={title} aria-label={title}>
      <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
        <path
          fill="currentColor"
          d="M12 2c.65 5.6 4.4 9.35 10 10-5.6.65-9.35 4.4-10 10-.65-5.6-4.4-9.35-10-10 5.6-.65 9.35-4.4 10-10Z"
        />
      </svg>
      <span className="sr-only">{title}</span>
    </span>
  )
}

export function CelerovaNavigation({
  items = [],
  user,
  brandTitle = 'Celerova',
  className,
  onNavigate,
  children,
}: CelerovaNavigationProps) {
  const queryClient = useQueryClient()
  const { appearance } = useConsoleAppearance()
  const unreadCount = useUnreadNotificationCount()
  const [activePath, setActivePath] = useState(() =>
    typeof window === 'undefined' ? '/workspace' : window.location.pathname,
  )
  const [displayState, setDisplayState] = useState<'expanded' | 'collapsed'>(
    appearance.sidebarCollapsed ? 'collapsed' : 'expanded',
  )

  useEffect(() => {
    setDisplayState(appearance.sidebarCollapsed ? 'collapsed' : 'expanded')
  }, [appearance.sidebarCollapsed])

  useEffect(() => {
    const sync = () => setActivePath(window.location.pathname)
    window.addEventListener('popstate', sync)
    window.addEventListener('pactor:sitemap-navigate', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('pactor:sitemap-navigate', sync)
    }
  }, [])

  const navigationItems = useMemo(
    () =>
      toNavigationItems(
        items,
        appearance.navigation.showUnreadBadge === false ? 0 : unreadCount,
      ),
    [appearance.navigation.showUnreadBadge, items, unreadCount],
  )

  const userMenu = useMemo<NavigationUserMenuConfig>(() => {
    return {
      user: {
        name:
          user?.displayName ??
          user?.name ??
          user?.username ??
          user?.id ??
          '成员',
        email: user?.email ?? '',
        plan: '产品原型',
      },
      items: [...ACCOUNT_ITEMS],
      defaultStatus: 'available',
      defaultTheme:
        appearance.colorMode === 'light' || appearance.colorMode === 'dark'
          ? appearance.colorMode
          : 'system',
      showTheme: true,
      showLanguage: false,
      showName: false,
      align: 'start',
      side: 'right',
    }
  }, [appearance.colorMode, user])

  const handleNavigate = useCallback(
    (route: string) => {
      if (!route.startsWith('/')) return
      setActivePath(route)
      onNavigate?.(route)
    },
    [onNavigate],
  )

  const handleSignOut = useCallback(async () => {
    try {
      await portalTransport.adapter.request({
        method: 'POST',
        url: '/api/auth/logout',
      })
    } catch {
      // A stale session is already logged out from the UI's point of view.
    } finally {
      queryClient.clear()
      window.location.assign('/login')
    }
  }, [queryClient])

  return (
    <Navigation
      brand={brandMark(brandTitle)}
      items={navigationItems}
      navigation={NAVIGATION}
      activePath={activePath}
      displayState={displayState}
      onDisplayStateChange={(state) => {
        if (state === 'expanded' || state === 'collapsed') setDisplayState(state)
      }}
      userMenu={userMenu}
      className={['comlino-shell-root', className].filter(Boolean).join(' ')}
      onNavigate={({ route }) => handleNavigate(route)}
      onUserMenuSelect={handleNavigate}
      onUserMenuSignOut={handleSignOut}
    >
      <div className="comlino-shell-content">{children}</div>
    </Navigation>
  )
}
