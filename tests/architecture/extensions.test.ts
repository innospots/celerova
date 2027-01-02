// @vitest-environment node

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const fixtureRoot = join(root, 'tests/fixtures/plugin-probe')

function readJson(file: string): Record<string, any> {
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, any>
}

function walk(rootDirectory: string, predicate: (file: string) => boolean): string[] {
  if (!existsSync(rootDirectory)) return []
  const output: string[] = []
  for (const entry of readdirSync(rootDirectory, { withFileTypes: true })) {
    const full = join(rootDirectory, entry.name)
    if (entry.isDirectory()) output.push(...walk(full, predicate))
    else if (entry.isFile() && predicate(full)) output.push(full)
  }
  return output
}

describe('extension architecture', () => {
  it('does not place feature extensions inside packages', () => {
    const packageDirectories = readdirSync(join(root, 'packages'), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
      .sort()
    expect(packageDirectories).toEqual([
      'console',
      'contracts',
      'core',
      'prototype-api',
    ])
    expect(existsSync(join(root, 'packages/extensions'))).toBe(false)
    expect(existsSync(join(root, 'plugins'))).toBe(true)
  })

  it('keeps base modules independent from plugins and test fixtures', () => {
    for (const group of ['apps', 'packages']) {
      const groupDirectory = join(root, group)
      for (const entry of readdirSync(groupDirectory, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const manifestPath = join(groupDirectory, entry.name, 'package.json')
        if (!existsSync(manifestPath)) continue
        const manifest = readJson(manifestPath)
        const dependencies = {
          ...(manifest.dependencies ?? {}),
          ...(manifest.devDependencies ?? {}),
          ...(manifest.peerDependencies ?? {}),
          ...(manifest.optionalDependencies ?? {}),
        }
        for (const dependency of Object.keys(dependencies)) {
          expect(dependency, `${relative(root, manifestPath)} -> ${dependency}`).not.toMatch(
            /(?:^|[/@])(?:plugins|fixtures)\/|test\.celerova\.probe/,
          )
        }
      }
    }
  })

  it('publishes the full-stack fixture as a self-contained path module', () => {
    const extension = readFileSync(join(fixtureRoot, 'extension.yaml'), 'utf8')
    expect(extension).toMatch(/^\s+path:\s+\.\/dist\/frontend$/m)
    expect(extension).not.toMatch(/^\s+package:/m)

    const stageScript = readFileSync(
      join(fixtureRoot, 'scripts/stage-frontend.mjs'),
      'utf8',
    )
    expect(stageScript).toContain("join(root, 'dist', 'frontend')")
    expect(stageScript).toContain("join(frontendRoot, 'package.json')")
    expect(stageScript).toContain("join(frontendRoot, 'pactor.module.json')")
    expect(stageScript).toContain("join(frontendRoot, 'dist-module')")
    expect(stageScript).toContain("yamlRoot: 'dist-module/dsl'")
    expect(stageScript).toContain("clientEntry: 'dist-module/client/index.js'")
  })

  it('keeps the host-maintained console module on Comlino package discovery', () => {
    const manifest = readFileSync(join(root, 'packages/console/extension.yaml'), 'utf8')
    expect(manifest).toContain("package: '@celerova/console'")
    expect(manifest).not.toMatch(/^\s+path:/m)
  })

  it('stores extension configuration by packaged artifacts, not source paths', () => {
    const desired = readFileSync(
      join(root, 'config/extensions.portal.yaml'),
      'utf8',
    )
    expect(desired).not.toMatch(/plugins\/|tests\/fixtures\/|\.\.\//)
    expect(desired).toContain('celerova.console:')
    expect(desired).toContain('celerova.prototype-api:')

    const lockPath = join(root, 'config/extensions.portal.lock.yaml')
    if (existsSync(lockPath)) {
      const lock = readFileSync(lockPath, 'utf8')
      expect(lock).not.toMatch(/plugins\/|tests\/fixtures\/|\.\.\//)
      for (const match of lock.matchAll(/^\s+uri:\s+(\S+)$/gm)) {
        expect(match[1]).not.toMatch(/^plugins\//)
      }
    }
  })

  it('uses public slot naming and avoids internal cross-extension imports', () => {
    const sourceFiles = [
      ...walk(join(fixtureRoot, 'src/clients'), (file) => /\.(?:ts|tsx)$/.test(file)),
      ...walk(join(root, 'plugins'), (file) => /\.(?:ts|tsx)$/.test(file)),
    ]
    for (const file of sourceFiles) {
      const source = readFileSync(file, 'utf8')
      expect(source, relative(root, file)).not.toMatch(
        /from ['"][^'"]*(?:packages\/console\/src|console\/src\/|@celerova\/console\/)/,
      )
      for (const match of source.matchAll(/['"](celerova\.slot\.[^'"]+)['"]/g)) {
        expect(match[1], relative(root, file)).toMatch(
          /^celerova\.slot\.[a-z0-9-]+(?:\.[a-z0-9-]+)+$/,
        )
      }
    }
  })
})
