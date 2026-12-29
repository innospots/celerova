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
import { useMemo } from 'react';

const DOCK_PRIMARY_NAVIGATION: NavigationConfig = {
  layout: 'rail',
  rail: {
    variant: 'dock',
    item: { display: 'icon', direction: 'horizontal' },
    dock: { align: 'center', offset: 12, padding: 10, gap: 6, maxHeight: '90%' },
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
      <div
        title="Celerova"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '2px 0',
        }}
      >
        <span
          style={{
            width: 32,
            height: 32,
            borderRadius: 9,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'var(--primary)',
            color: 'var(--primary-foreground)',
            fontWeight: 700,
            fontSize: 15,
          }}
        >
          C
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
        showName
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
      renderIcon={(name) => <Icon name={name} />}
    >
      <NavigationRoot header={header} footer={footer} />
    </NavigationProvider>
  );
}
