import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const tmp = join(root, '.tmp')
mkdirSync(tmp, { recursive: true })

function run(args) {
  const result = spawnSync('pnpm', ['exec', 'comlino', ...args], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

const baseModules = [
  { dir: 'packages/console', archive: 'celerova-console.tgz' },
  { dir: 'packages/prototype-api', archive: 'celerova-prototype-api.tgz' },
]

for (const module of baseModules) {
  run(['extension', 'validate', module.dir])
  const archive = join(tmp, module.archive)
  run(['extension', 'pack', module.dir, '--format', 'tgz', '--out', archive])
  run(['extension', 'install', archive, '--format', 'tgz', '--target', 'portal'])
}

const planFile = join(tmp, 'extensions-plan.json')
run(['extension', 'plan', '--target', 'portal', '--out', planFile])
run(['extension', 'apply', planFile])
