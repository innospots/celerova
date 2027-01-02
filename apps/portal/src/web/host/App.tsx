import { useEffect, useMemo, useState, type ComponentProps } from 'react'
import {
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { SitemapApp } from '@pactor-app/app'
import { Login } from '@pactor-app/blocks'
import { mergeModuleExtensions } from '@comlino/ui-modules'
import { moduleExtensions } from 'virtual:comlino-modules'
import { CelerovaNavigation } from './CelerovaNavigation.js'
import { AppToaster } from './AppToaster.js'
import { resolveActiveScope } from './context.js'
import { portalTransport } from './http-adapter.js'

type SitemapProps = ComponentProps<typeof SitemapApp>
type AppComponent = NonNullable<SitemapProps['components']>[string]
type AppAction = NonNullable<SitemapProps['actions']>[string]

function PortalRedirect({ to = '/workspace' }: { to?: string }) {
  useEffect(() => {
    window.location.replace(to)
  }, [to])
  return <div className="comlino-loading">正在进入 Celerova…</div>
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        const status = (error as { status?: number }).status
        if (status !== undefined && status >= 400 && status < 500) return false
        return failureCount < 1
      },
    },
    mutations: { retry: false },
  },
})

export function App() {
  const merged = useMemo(
    () =>
      mergeModuleExtensions<AppComponent, AppAction>(moduleExtensions),
    [],
  )
  const [ready, setReady] = useState(false)

  useEffect(() => {
    let cancelled = false
    if (window.location.pathname === '/login') {
      setReady(true)
      return () => {
        cancelled = true
      }
    }
    void resolveActiveScope().finally(() => {
      if (!cancelled) setReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const components = useMemo(
    () => ({
      ...merged.components,
      Login,
      CelerovaNavigation,
      PortalRedirect,
    }),
    [merged.components],
  )

  return (
    <QueryClientProvider client={queryClient}>
      {ready ? (
        <SitemapApp
          sources={['/api/sitemap']}
          pageEndpoint={(pageId: string) => `/api/pages/${pageId}`}
          httpAdapter={portalTransport.pactorHooks}
          locale="zh-CN"
          defaultLocale="zh-CN"
          loading={<div className="comlino-loading">加载中…</div>}
          renderNotFound={(path) => (
            <div className="comlino-not-found">页面不存在：{path}</div>
          )}
          renderError={(error) => (
            <div className="comlino-error">加载失败：{error.message}</div>
          )}
          components={components}
          actions={merged.actions}
          messages={merged.messages}
        />
      ) : (
        <div className="comlino-loading">正在连接 Celerova…</div>
      )}
      <AppToaster />
    </QueryClientProvider>
  )
}
