// @vitest-environment node

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const contractsRoot = join(root, 'packages/contracts/src')
const prototypeRoot = join(root, 'packages/prototype-api/src')

function walk(
  directory: string,
  predicate: (file: string) => boolean,
): string[] {
  if (!existsSync(directory)) return []
  const output: string[] = []
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const full = join(directory, entry.name)
    if (entry.isDirectory()) output.push(...walk(full, predicate))
    else if (entry.isFile() && predicate(full)) output.push(full)
  }
  return output
}

function directories(directory: string): string[] {
  if (!existsSync(directory)) return []
  return readdirSync(directory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => join(directory, entry.name))
    .sort()
}

describe('prototype-api structure', () => {
  it('keeps one endpoint file per base contract and exactly one binding per endpoint', () => {
    const contractFiles = walk(contractsRoot, (file) =>
      file.endsWith('.contract.ts'),
    )
    const endpointFiles = walk(prototypeRoot, (file) =>
      file.endsWith('.endpoint.ts'),
    )

    expect(endpointFiles).toHaveLength(contractFiles.length)
    expect(endpointFiles.length).toBeGreaterThan(0)

    for (const file of endpointFiles) {
      const source = readFileSync(file, 'utf8')
      const bindings = source.match(/\bbindContract\s*\(/g) ?? []
      expect(bindings, relative(root, file)).toHaveLength(1)
      expect(source, relative(root, file)).toMatch(
        /from ['"]@celerova\/contracts['"]/,
      )
    }
  })

  it('aggregates every feature through a register file without direct bindings', () => {
    const endpointFeatures = directories(prototypeRoot).filter((directory) =>
      walk(join(directory, 'endpoint'), (file) => file.endsWith('.endpoint.ts'))
        .length > 0,
    )

    for (const featureDirectory of endpointFeatures) {
      const feature = basename(featureDirectory)
      const registerFile = join(
        featureDirectory,
        'endpoint',
        `register-${feature}-endpoints.ts`,
      )
      expect(existsSync(registerFile), relative(root, registerFile)).toBe(true)

      const source = readFileSync(registerFile, 'utf8')
      expect(source, relative(root, registerFile)).not.toMatch(/\bbindContract\s*\(/)
    }
  })

  it('derives every feature fixture from the generated snapshot', () => {
    const fixtureFiles = walk(prototypeRoot, (file) =>
      file.endsWith('.fixture.ts'),
    )
    const fixtureFeatures = fixtureFiles
      .map((file) => relative(prototypeRoot, file).split('/')[0])
      .sort()

    expect(fixtureFeatures).toEqual([
      'agent',
      'collaboration',
      'field',
      'label',
      'member',
      'milestone',
      'navigation',
      'notification',
      'project',
      'review',
      'run',
      'saved-query',
      'task',
      'workspace',
    ])

    for (const file of fixtureFiles) {
      const source = readFileSync(file, 'utf8')
      expect(source, relative(root, file)).toContain(
        "from '../../shared/mock/fixture-slice.js'",
      )
      expect(source, relative(root, file)).toContain(
        "from '../../shared/mock/seed.generated.js'",
      )
      expect(source, relative(root, file)).toMatch(
        /cloneFixtureSlice\(PROTOTYPE_SEED\./,
      )
    }
  })

  it('does not leave empty source directories or prototype server scaffolding', () => {
    const sourceRoots = [
      join(root, 'apps/portal/src'),
      join(root, 'packages/contracts/src'),
      join(root, 'packages/console/src'),
      join(root, 'packages/prototype-api/src'),
    ]

    const emptyDirectories: string[] = []
    const collectEmpty = (directory: string): void => {
      if (!existsSync(directory)) return
      const entries = readdirSync(directory, { withFileTypes: true })
      if (entries.length === 0) {
        emptyDirectories.push(relative(root, directory))
        return
      }
      for (const entry of entries) {
        if (entry.isDirectory()) collectEmpty(join(directory, entry.name))
      }
    }

    for (const sourceRoot of sourceRoots) collectEmpty(sourceRoot)

    expect(emptyDirectories).toEqual([])
    expect(
      existsSync(join(root, 'packages/prototype-api/src/server')),
    ).toBe(false)
  })

  it('keeps reserved backend structure without executable implementation', () => {
    for (const placeholder of [
      'packages/core',
      'packages/console/src/server',
    ]) {
      expect(existsSync(join(root, placeholder)), placeholder).toBe(true)
      const executableFiles = walk(join(root, placeholder), (file) =>
        /\.(?:ts|tsx|js|mjs|cjs)$/.test(file),
      )
      expect(executableFiles, placeholder).toEqual([])
    }
    expect(existsSync(join(root, 'packages/core/package.json'))).toBe(false)
  })
})
