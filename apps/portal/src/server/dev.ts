import { resolve } from 'node:path'
import { createServer } from 'vite'
import { appRoot, createPortalApp } from './app.js'
import { bootstrapCelerovaPortal } from './bootstrap.js'

type Next = (error?: unknown) => void
type Middleware = (request: unknown, response: unknown, next: Next) => void

function ensureDevKeys(): void {
  process.env.COMLINO_MASTER_KEY ??= Buffer.alloc(32, 17).toString('base64')
  process.env.PORTAL_AUTH_KEY ??= Buffer.alloc(32, 18).toString('base64')
}

async function main(): Promise<void> {
  ensureDevKeys()

  const viteMiddleware: { current?: Middleware } = {}
  const delegate: Middleware = (request, response, next) => {
    if (!viteMiddleware.current) {
      next()
      return
    }
    viteMiddleware.current(request, response, next)
  }

  const app = await createPortalApp({ middleware: [delegate] })
  await app.start()
  await bootstrapCelerovaPortal(app.ctx)

  const http = app.ctx.get('http') as { httpServer: import('node:http').Server }
  const vite = await createServer({
    root: appRoot,
    configFile: resolve(appRoot, 'vite.config.ts'),
    appType: 'spa',
    server: {
      middlewareMode: true,
      ws: { server: http.httpServer },
      host: '127.0.0.1',
    },
  })
  viteMiddleware.current = vite.middlewares as unknown as Middleware

  console.log('Celerova Portal dev: http://127.0.0.1:3000')
  const shutdown = async (): Promise<void> => {
    await vite.close().catch(() => undefined)
    await app.stop()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Celerova Portal dev failed: ${message}`)
  process.exit(1)
})
