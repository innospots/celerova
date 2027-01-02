import { dirname, join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

process.env.COMLINO_MASTER_KEY ??= Buffer.alloc(32, 17).toString('base64')
process.env.PORTAL_AUTH_KEY ??= Buffer.alloc(32, 18).toString('base64')

function run(args) {
  const result = spawnSync('pnpm', args, {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
  if (result.status !== 0) process.exit(result.status ?? 1)
}

run(['build:contracts'])
run(['build:modules'])
run(['install:base'])

const child = spawn('pnpm', ['--filter', '@celerova/portal', 'dev'], {
  cwd: root,
  stdio: 'inherit',
  env: process.env,
})

const forward = (signal) => {
  if (!child.killed) child.kill(signal)
}
process.on('SIGINT', () => forward('SIGINT'))
process.on('SIGTERM', () => forward('SIGTERM'))
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exit(code ?? 0)
})
