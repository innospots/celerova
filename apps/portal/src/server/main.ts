import { createPortalApp } from './app.js'
import { bootstrapCelerovaPortal } from './bootstrap.js'

function ensureRuntimeKeys(): void {
  if (process.env.COMLINO_MASTER_KEY && process.env.PORTAL_AUTH_KEY) return
  if (process.env.NODE_ENV === 'production') {
    throw new Error('COMLINO_MASTER_KEY and PORTAL_AUTH_KEY are required in production')
  }
  process.env.COMLINO_MASTER_KEY ??= Buffer.alloc(32, 17).toString('base64')
  process.env.PORTAL_AUTH_KEY ??= Buffer.alloc(32, 18).toString('base64')
}

async function main(): Promise<void> {
  ensureRuntimeKeys()
  const app = await createPortalApp({ serveClient: true })
  await app.start()
  await bootstrapCelerovaPortal(app.ctx)

  console.log('Celerova Portal ready: http://127.0.0.1:3000')
  const shutdown = async (): Promise<void> => {
    await app.stop()
    process.exit(0)
  }
  process.on('SIGINT', () => void shutdown())
  process.on('SIGTERM', () => void shutdown())
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(`Celerova Portal failed: ${message}`)
  process.exit(1)
})
