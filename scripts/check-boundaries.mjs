import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const errors = []
const ignoredDirectories = new Set(['node_modules', 'dist', 'dist-module', '.tmp'])

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

function listFiles(directory, predicate, output = []) {
  if (!existsSync(directory)) return output
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    if (ignoredDirectories.has(entry.name)) continue
    const fullPath = join(directory, entry.name)
    if (entry.isDirectory()) listFiles(fullPath, predicate, output)
    else if (predicate(fullPath)) output.push(fullPath)
  }
  return output
}

function findWorkspacePackages() {
  const packages = []
  for (const group of ['apps', 'packages', 'plugins']) {
    const groupDirectory = join(root, group)
    if (!existsSync(groupDirectory)) continue
    for (const entry of readdirSync(groupDirectory, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const directory = join(groupDirectory, entry.name)
      const packageFile = join(directory, 'package.json')
      if (existsSync(packageFile)) {
        packages.push({ directory, packageJson: readJson(packageFile) })
      }
    }
  }
  return packages
}

function dependencyMap(packageJson) {
  return {
    ...(packageJson.dependencies ?? {}),
    ...(packageJson.devDependencies ?? {}),
    ...(packageJson.peerDependencies ?? {}),
    ...(packageJson.optionalDependencies ?? {}),
  }
}

function add(relativeFile, lineNumber, message) {
  errors.push(`${relativeFile}${lineNumber > 0 ? `:${lineNumber}` : ''}: ${message}`)
}

const legacyPaths = [
  'next.config.ts',
  'apps/web-shell',
  'packages/task-app',
  'packages/task-core',
  'packages/extensions',
  'src',
  'presets',
]
for (const legacyPath of legacyPaths) {
  if (existsSync(join(root, legacyPath))) {
    add(legacyPath, 0, 'legacy or out-of-scope path must not exist')
  }
}

for (const placeholderRoot of [
  'plugins',
  'packages/core',
  'packages/console/src/server',
]) {
  if (!existsSync(join(root, placeholderRoot))) {
    add(placeholderRoot, 0, 'required target structure placeholder is missing')
    continue
  }
  if (placeholderRoot === 'plugins') continue
  const executableFiles = listFiles(join(root, placeholderRoot), (file) =>
    /\.(?:ts|tsx|js|mjs|cjs)$/.test(file),
  )
  for (const file of executableFiles) {
    add(
      relative(root, file),
      0,
      'prototype phase placeholder cannot contain executable implementation',
    )
  }
}

if (existsSync(join(root, 'packages/core/package.json'))) {
  add(
    'packages/core/package.json',
    0,
    'formal backend core package is not active in the prototype phase',
  )
}

if (existsSync(join(root, 'packages'))) {
  const packageExtensions = readdirSync(join(root, 'packages'), {
    withFileTypes: true,
  })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter(
      (name) => !['console', 'contracts', 'core', 'prototype-api'].includes(name),
    )
  for (const name of packageExtensions) {
    add(`packages/${name}`, 0, 'feature extensions must live outside packages/')
  }
}

const packages = findWorkspacePackages()
const packageByName = new Map(packages.map((entry) => [entry.packageJson.name, entry]))
const dependencyGraph = new Map()

for (const { directory, packageJson } of packages) {
  const relativeDirectory = relative(root, directory)
  const packageFile = relative(root, join(directory, 'package.json'))
  const dependencies = dependencyMap(packageJson)
  const workspaceDependencies = new Set()

  for (const [dependency, version] of Object.entries(dependencies)) {
    if (
      typeof version === 'string' &&
      /(?:^|[./])(?:plugins|tests\/fixtures)\//.test(version)
    ) {
      add(packageFile, 0, `workspace dependency cannot directly reference ${version}`)
    }
    if (packageByName.has(dependency)) workspaceDependencies.add(dependency)
    if (relativeDirectory.startsWith('plugins/') && dependency.startsWith('@celerova/')) {
      if (dependency !== '@celerova/contracts') {
        add(packageFile, 0, `plugin cannot depend on base implementation ${dependency}`)
      }
    }
    if (
      (relativeDirectory.startsWith('apps/') || relativeDirectory.startsWith('packages/')) &&
      (dependency.startsWith('@celerova/plugin-') ||
        dependency.includes('test.celerova.probe') ||
        dependency.includes('/fixture'))
    ) {
      add(packageFile, 0, `base product cannot depend on plugin/fixture ${dependency}`)
    }
  }
  dependencyGraph.set(packageJson.name, workspaceDependencies)

  if (
    (relativeDirectory.startsWith('apps/') || relativeDirectory.startsWith('packages/')) &&
    existsSync(join(directory, 'extension.yaml'))
  ) {
    const manifest = readFileSync(join(directory, 'extension.yaml'), 'utf8')
    if (/^\s+path:\s+.*(?:plugins\/|tests\/fixtures\/)/m.test(manifest)) {
      add(
        relative(root, join(directory, 'extension.yaml')),
        0,
        'base extension cannot load plugin source',
      )
    }
    if (/package:\s+['"]?(?:plugins\/|tests\/fixtures\/)/m.test(manifest)) {
      add(
        relative(root, join(directory, 'extension.yaml')),
        0,
        'base extension cannot package plugin source',
      )
    }
  }

  if (relativeDirectory.startsWith('plugins/')) {
    const extensionFile = join(directory, 'extension.yaml')
    if (existsSync(extensionFile)) {
      const manifest = readFileSync(extensionFile, 'utf8')
      if (!/^\s+path:\s+\.\/dist\/frontend$/m.test(manifest)) {
        add(
          relative(root, extensionFile),
          0,
          'feature extension frontend modules must use path: ./dist/frontend',
        )
      }
      if (/^\s+package:/m.test(manifest)) {
        add(
          relative(root, extensionFile),
          0,
          'feature extension cannot rely on host package discovery',
        )
      }
    }
  }
}

function visit(name, path, visiting, visited) {
  if (visiting.has(name)) {
    errors.push(`dependency cycle: ${[...path, name].join(' -> ')}`)
    return
  }
  if (visited.has(name)) return
  visiting.add(name)
  for (const dependency of dependencyGraph.get(name) ?? []) {
    visit(dependency, [...path, name], visiting, visited)
  }
  visiting.delete(name)
  visited.add(name)
}

const visited = new Set()
for (const name of dependencyGraph.keys()) visit(name, [], new Set(), visited)

for (const { directory } of packages) {
  for (const file of listFiles(directory, (value) => /\.(?:ts|tsx|js|mjs)$/.test(value))) {
    const relativeFile = relative(root, file)
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, index) => {
      const lineNumber = index + 1
      if (/from ['"]@celerova\/[^'"]+\/src\//.test(line)) {
        add(relativeFile, lineNumber, 'deep @celerova source import is forbidden')
      }
      if (relativeFile.startsWith('packages/contracts/src/')) {
        if (
          /from ['"](?:react|react-dom|@pactor-app\/|@pactor-app['"]|@comlino\/|cordis|node:|fs['"]|path['"])/.test(
            line,
          )
        ) {
          add(relativeFile, lineNumber, 'contracts must stay framework-free')
        }
      }
      if (relativeFile.startsWith('packages/console/src/clients/')) {
        if (
          /from ['"](?:@celerova\/prototype-api|node:|cordis|.*\/server\/|.*\/fixture)/.test(
            line,
          )
        ) {
          add(relativeFile, lineNumber, 'client cannot import server, mock, or framework server code')
        }
        if (/\bfetch\s*\(/.test(line)) {
          add(relativeFile, lineNumber, 'client must use the host HttpAdapter, not fetch()')
        }
        if (/\bisMock\b/.test(line)) {
          add(relativeFile, lineNumber, 'client cannot branch on mock mode')
        }
      }
      if (relativeFile.startsWith('apps/portal/src/web/')) {
        if (
          /from ['"](?:@celerova\/prototype-api|node:|cordis|.*\/fixture|.*\/server\/)/.test(
            line,
          )
        ) {
          add(relativeFile, lineNumber, 'Portal web cannot import server, mock, or Node code')
        }
        if (/\bisMock\b/.test(line)) {
          add(relativeFile, lineNumber, 'Portal web cannot branch on mock mode')
        }
      }
      if (relativeFile.startsWith('plugins/')) {
        if (
          /from ['"]@celerova\/(?!contracts(?:['"]|\/))/.test(line) ||
          (/from ['"][^'"]*\/src\//.test(line) && /@celerova\//.test(line))
        ) {
          add(
            relativeFile,
            lineNumber,
            'plugin may only import public contracts, never base implementation',
          )
        }
      }
      if (relativeFile.startsWith('tests/fixtures/')) {
        if (/from ['"][^'"]*(?:packages\/console\/src|console\/src\/|@celerova\/console\/)/.test(line)) {
          add(
            relativeFile,
            lineNumber,
            'fixture extension cannot import console implementation internals',
          )
        }
      }
      if (
        relativeFile.startsWith('plugins/') ||
        relativeFile.startsWith('tests/fixtures/')
      ) {
        for (const match of line.matchAll(/['"](celerova\.slot\.[^'"]+)['"]/g)) {
          if (!/^celerova\.slot\.[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(match[1])) {
            add(relativeFile, lineNumber, `invalid public slot name ${match[1]}`)
          }
        }
      }
    })
  }
}

for (const configFile of ['config/extensions.portal.yaml', 'config/extensions.portal.lock.yaml']) {
  const fullPath = join(root, configFile)
  if (!existsSync(fullPath)) continue
  const content = readFileSync(fullPath, 'utf8')
  if (/(?:plugins\/|tests\/fixtures\/)/.test(content)) {
    add(configFile, 0, 'extension deployment config must reference packaged artifacts only')
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}

console.log(`Boundary check passed (${packages.length} workspace packages)`)
