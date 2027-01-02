import { useMemo } from 'react'
import { useRendererOptional } from '@pactor-app/runtime'
import type { HttpAdapter } from '@pactor-app/runtime'
import { createConsoleApi, type ConsoleApi } from './console-api'
import { createConsoleFetcher } from './console-fetcher'
import type { ConsoleFetcher } from '../models/task-data-source'

function runtimeHttp(): HttpAdapter {
  const renderer = useRendererOptional()
  if (!renderer) {
    throw new Error('Console 页面必须在 Pactor Renderer 中渲染')
  }
  return renderer.context.http
}

export function useConsoleApi(): ConsoleApi {
  const http = runtimeHttp()
  return useMemo(() => createConsoleApi(http), [http])
}

export function useConsoleFetcher(): ConsoleFetcher {
  const http = runtimeHttp()
  return useMemo(() => createConsoleFetcher(http), [http])
}
