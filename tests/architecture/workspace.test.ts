// @vitest-environment node

import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)))
const walk = (directory: string, output: string[] = []): string[] => {
  if (!existsSync(directory)) return output
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) walk(fullPath, output)
    else if (entry.isFile()) output.push(fullPath)
  }
  return output
}
const rootPackage = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
) as {
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  scripts?: Record<string, string>
}

describe('target workspace', () => {
  it('contains only the target modules and removes legacy runtime paths', () => {
    for (const removed of [
      'next.config.ts',
      'apps/web-shell',
      'packages/task-app',
      'packages/task-core',
      'packages/extensions',
      'src',
      'presets',
      'public',
    ]) {
      expect(existsSync(resolve(root, removed)), removed).toBe(false)
    }

    expect(existsSync(resolve(root, 'apps/portal'))).toBe(true)
    expect(existsSync(resolve(root, 'packages/contracts'))).toBe(true)
    expect(existsSync(resolve(root, 'packages/console'))).toBe(true)
    expect(existsSync(resolve(root, 'packages/core'))).toBe(true)
    expect(existsSync(resolve(root, 'packages/prototype-api'))).toBe(true)
    expect(existsSync(resolve(root, 'packages/console/src/server'))).toBe(true)
    expect(existsSync(resolve(root, 'plugins'))).toBe(true)
  })

  it('keeps formal backend structure placeholders free of runtime implementation', () => {
    for (const placeholder of [
      'packages/core',
      'packages/console/src/server',
    ]) {
      const executableFiles = walk(resolve(root, placeholder)).filter((file) =>
        /\.(?:ts|tsx|js|mjs|cjs)$/.test(file),
      )
      expect(executableFiles, placeholder).toEqual([])
    }
    expect(existsSync(resolve(root, 'packages/core/package.json'))).toBe(false)
    expect(existsSync(resolve(root, 'packages/core/README.md'))).toBe(true)
    expect(
      existsSync(resolve(root, 'packages/console/src/server/README.md')),
    ).toBe(true)
    expect(existsSync(resolve(root, 'plugins/README.md'))).toBe(true)
    expect(existsSync(resolve(root, 'plugins/package.json'))).toBe(false)
  })

  it('uses the prototype toolchain without legacy runtime dependencies', () => {
    expect(rootPackage.devDependencies ?? {}).not.toHaveProperty('next')
    expect(rootPackage.devDependencies ?? {}).not.toHaveProperty('eslint-config-next')
    expect(rootPackage.dependencies ?? {}).not.toHaveProperty('better-sqlite3')
    expect(rootPackage.dependencies ?? {}).not.toHaveProperty('@celerova/task-core')
    expect(rootPackage.dependencies ?? {}).not.toHaveProperty('@celerova/task-app')
    expect(rootPackage.dependencies ?? {}).not.toHaveProperty('@celerova/prototype-api')
    expect(rootPackage.scripts ?? {}).toHaveProperty('check')
    expect(rootPackage.scripts ?? {}).toHaveProperty('test:e2e')
    expect(rootPackage.scripts ?? {}).toHaveProperty('test:visual')
    expect(rootPackage.scripts ?? {}).not.toHaveProperty('postinstall')
  })

  it('declares the dev middleware bridge required by the Vite portal host', () => {
    const portalPackage = JSON.parse(
      readFileSync(resolve(root, 'apps/portal/package.json'), 'utf8'),
    ) as {
      devDependencies?: Record<string, string>
    }
    expect(portalPackage.devDependencies ?? {}).toHaveProperty('@fastify/middie')
  })

  it('keeps plugin workspaces and generated state outside source packages', () => {
    const workspace = readFileSync(resolve(root, 'pnpm-workspace.yaml'), 'utf8')
    expect(workspace).toContain('- apps/*')
    expect(workspace).toContain('- packages/*')
    expect(workspace).toContain('- plugins/*')

    const gitignore = readFileSync(resolve(root, '.gitignore'), 'utf8')
    expect(gitignore).toMatch(/^\/\.data\/$/m)
    expect(gitignore).toMatch(/^\/extensions\/$/m)
    expect(gitignore).not.toContain('.next/')
    expect(gitignore).not.toContain('apps/web-shell')
  })
})
