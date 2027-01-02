import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const result = spawnSync(
  'pnpm',
  ['exec', 'vitest', 'run', 'tests/extensions/plugin-lifecycle.test.ts'],
  {
    cwd: root,
    stdio: 'inherit',
  },
)

process.exit(result.status ?? 1)
