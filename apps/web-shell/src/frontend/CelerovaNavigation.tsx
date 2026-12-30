'use client';

import {
  ShellUserMenu,
  useShellAppearance,
  type NavigationMenuItem,
  type ShellNavigationProps,
} from '@pactor-app/shell/client';
import { Icon } from '@pactor-app/ui';
import {
  NavigationProvider,
  NavigationRoot,
  type NavigationConfig,
  type NavigationItem,
} from '@pactor-app/ui/ui';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';

const DOCK_PRIMARY_NAVIGATION: NavigationConfig = {
  layout: 'rail',
  rail: {
    variant: 'dock',
    item: { display: 'icon', direction: 'horizontal' },
    dock: { align: 'center', offset: 0, padding: 0, gap: 12, maxHeight: '100%' },
  },
  interaction: {
    trigger: 'click',
    behavior: 'expand-primary',
    openDelay: 150,
    closeDelay: 250,
    closeOnSelect: true,
  },
  primaryPanel: {
    item: { display: 'icon-label', direction: 'horizontal' },
  },
  secondaryPanel: {
    variant: 'card',
    presentation: 'tree',
    item: { display: 'icon-label', direction: 'horizontal' },
  },
  appearance: {
    display: 'icon-label',
    direction: 'horizontal',
    activeStyle: 'soft',
    density: 'normal',
    iconScope: 'all',
    indicatorSide: 'left',
    background: 'surface',
    labelLines: 1,
  },
  responsive: { mobile: 'drawer', tablet: false },
};

function menuRoute(item: NavigationMenuItem): string | undefined {
  if (item.path) return item.path;
  if (item.key?.startsWith('/')) return item.key;
  return undefined;
}

function toNavigationItems(menus: NavigationMenuItem[] | undefined): NavigationItem[] {
  if (!menus) return [];
  return menus.flatMap((menu) => {
    if (menu.hidden || (menu as { visible?: boolean }).visible === false) return [];
    const route = menuRoute(menu);
    const children = menu.children?.length ? toNavigationItems(menu.children) : undefined;
    const id = menu.id ?? menu.key ?? route ?? menu.title ?? menu.label;
    if (!id) return [];
    const hasChildren = Boolean(children?.length);
    if (!route && !hasChildren) return [];
    const label = menu.title ?? menu.label ?? '';
    return [
      {
        id: String(id),
        type: hasChildren ? 'module' : 'item',
        label,
        shortLabel: label,
        icon: menu.icon,
        ...(hasChildren ? { children, defaultRoute: route } : { route }),
      } as NavigationItem,
    ];
  });
}

export function CelerovaNavigation({
  menus,
  user,
  size = 'md',
}: ShellNavigationProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { navigation: appearanceNavigation } = useShellAppearance();
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    let alive = true;
    fetch('/api/v1/notifications?unreadOnly=true&limit=1')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { counts?: { all?: { unread?: number } } } | null) => {
        if (alive && data) setUnreadCount(Number(data.counts?.all?.unread ?? 0));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pathname]);

  const navigation = useMemo<NavigationConfig>(
    () => ({
      ...DOCK_PRIMARY_NAVIGATION,
      ...appearanceNavigation,
      rail: { ...DOCK_PRIMARY_NAVIGATION.rail, ...appearanceNavigation.rail },
      interaction: { ...DOCK_PRIMARY_NAVIGATION.interaction, ...appearanceNavigation.interaction },
      appearance: { ...DOCK_PRIMARY_NAVIGATION.appearance, ...appearanceNavigation.appearance },
    }),
    [appearanceNavigation],
  );

  const items = useMemo(() => toNavigationItems(menus), [menus]);

  const header = useMemo(
    () => (
      <div title="Celerova" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span
          style={{
            width: 42,
            height: 42,
            borderRadius: 14,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--primary)',
            color: 'var(--primary-foreground)',
            boxShadow: '0 4px 12px color-mix(in srgb, var(--foreground) 14%, transparent)',
          }}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M12 2c.65 5.6 4.4 9.35 10 10-5.6.65-9.35 4.4-10 10-.65-5.6-4.4-9.35-10-10 5.6-.65 9.35-4.4 10-10z" />
          </svg>
          <span className="sr-only">Celerova</span>
        </span>
      </div>
    ),
    [],
  );

  const footer = useMemo(
    () => (
      <ShellUserMenu
        variant="sidebar"
        user={{
          name: user?.name ?? '访客',
          email: user?.email ?? user?.username ?? '',
        }}
        items={[
          { label: '个人中心', value: '/profile', icon: 'user' },
          { label: '外观与主题', value: '/settings/themes', icon: 'palette' },
          { label: '配置中心', value: '/tasks/settings', icon: 'settings' },
        ]}
        showName={false}
        side="right"
        align="end"
        onSelect={(value: string) => router.push(value)}
        onSignOut={async () => {
          await fetch('/api/auth/logout', { method: 'POST' });
          router.push('/login');
        }}
      />
    ),
    [user, router],
  );

  return (
    <NavigationProvider
      items={items}
      navigation={navigation}
      size={size}
      activePath={pathname}
      labels={{ label: '一级导航' }}
      onNavigate={({ route }) => {
        if (route && route !== pathname) router.push(route);
      }}
      renderIcon={(name) => (
        <span style={{ position: 'relative', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={name} />
          {name === 'inbox' && unreadCount > 0 ? (
            <span
              className="nav-unread-dot"
              title={`${unreadCount} 条未读消息`}
              style={{
                position: 'absolute',
                top: -4,
                right: -5,
                width: 8,
                height: 8,
                borderRadius: 999,
                background: 'var(--tone-violet, #8c67f2)',
                boxShadow: '0 0 0 2px var(--card)',
              }}
            />
          ) : null}
        </span>
      )}
    >
      <NavigationRoot header={header} footer={footer} />
    </NavigationProvider>
  );
}
