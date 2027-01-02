import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const contractsRoot = join(root, 'packages/contracts/src')
const errors = []

for (const feature of readdirSync(contractsRoot, { withFileTypes: true })) {
  if (!feature.isDirectory() || feature.name === 'shared') continue
  const dir = join(contractsRoot, feature.name)
  const operationFiles = readdirSync(dir).filter((name) => name.endsWith('.contract.ts'))
  for (const file of operationFiles) {
    const source = readFileSync(join(dir, file), 'utf8')
    const count = (source.match(/defineContract\(/g) ?? []).length
    if (count !== 1) errors.push(`${feature.name}/${file}: must define exactly one contract (found ${count})`)
    if (!source.includes('WORKSPACE_SCOPE')) {
      errors.push(`${feature.name}/${file}: must use WORKSPACE_SCOPE`)
    }
  }
}

const schemaFile = join(contractsRoot, 'shared/contract.ts')
if (!existsSync(schemaFile)) errors.push('shared/contract.ts is missing')

if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}

console.log('Contract structure check passed')
