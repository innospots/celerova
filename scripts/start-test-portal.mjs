import { dirname, join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(root, 'apps/portal/dist/server/main.js')

const build = spawnSync('pnpm', ['build'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
})
if (build.status !== 0) process.exit(build.status ?? 1)

const child = spawn(process.execPath, [entry], {
  cwd: join(root, 'apps/portal'),
  stdio: 'inherit',
  env: {
    ...process.env,
    COMLINO_MASTER_KEY:
      process.env.COMLINO_MASTER_KEY ?? Buffer.alloc(32, 17).toString('base64'),
    PORTAL_AUTH_KEY:
      process.env.PORTAL_AUTH_KEY ?? Buffer.alloc(32, 18).toString('base64'),
  },
})

const forward = (signal) => {
  if (!child.killed) child.kill(signal)
}
process.on('SIGINT', () => forward('SIGINT'))
process.on('SIGTERM', () => forward('SIGTERM'))
child.on('exit', (code, signal) => {
  if (signal) process.exit(0)
  process.exit(code ?? 0)
})
