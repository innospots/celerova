import { createHash } from 'node:crypto'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:net'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type BrowserContext, type Page } from '@playwright/test'

export const repoRoot = resolve(fileURLToPath(new URL('../..', import.meta.url)))

const fixtureRoot = join(repoRoot, 'tests/fixtures/plugin-probe')
const comlinoBin = join(repoRoot, 'node_modules/@comlino/cli/bin/comlino.js')
const viteBin = join(repoRoot, 'node_modules/vite/bin/vite.js')
const tscBin = join(repoRoot, 'node_modules/typescript/bin/tsc')
const pactorBin = join(repoRoot, 'packages/console/node_modules/.bin/pactor')

const BASE_MODULES = [
  {
    id: 'celerova.console',
    directory: join(repoRoot, 'packages/console'),
    archiveName: 'celerova-console.tgz',
  },
  {
    id: 'celerova.prototype-api',
    directory: join(repoRoot, 'packages/prototype-api'),
    archiveName: 'celerova-prototype-api.tgz',
  },
] as const

const PROBE_MODULE = {
  id: 'test.celerova.probe',
  directory: fixtureRoot,
  archiveName: 'test-celerova-probe.tgz',
} as const

export interface ExtensionManifestSummary {
  id: string
  version: string
  digest: string
  targets: string[]
}

export interface PluginHost {
  root: string
  appDir: string
  port: number
  baseUrl: string
  artifactsDir: string
}

export interface RunningPortal {
  process: ChildProcess
  logs: () => string
  stop: () => Promise<void>
}

export interface BrowserSession {
  browser: Browser
  context: BrowserContext
  page: Page
  close: () => Promise<void>
}

function run(
  command: string,
  args: readonly string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
): string {
  const result = spawnSync(command, [...args], {
    cwd: options.cwd ?? repoRoot,
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  })
  if (result.status !== 0) {
    throw new Error(
      [
        `Command failed (${result.status ?? 'signal'}): ${command} ${args.join(' ')}`,
        result.stdout,
        result.stderr,
      ]
        .filter((part) => part && part.trim().length > 0)
        .join('\n'),
    )
  }
  return result.stdout
}

function runComlino(host: PluginHost, args: readonly string[]): string {
  return run(process.execPath, [comlinoBin, '--root', host.root, ...args], {
    cwd: host.root,
  })
}

async function freePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Could not allocate a test port')))
        return
      }
      const port = address.port
      server.close((error) => {
        if (error) reject(error)
        else resolvePort(port)
      })
    })
  })
}

function addProbeMenus(sitemapPath: string): void {
  const current = readFileSync(sitemapPath, 'utf8')
  const menus = `
  - id: probe-overview
    type: page
    pageId: 'test.celerova.probe:overview'
    path: /probe/overview
    title: 探针扩展
    resource: test.celerova.probe:view
    order: 80

  - id: probe-settings
    type: page
    pageId: 'test.celerova.probe:settings'
    path: /probe/settings
    title: 探针设置
    resource: test.celerova.probe:view
    order: 90
`
  writeFileSync(sitemapPath, `${current.trimEnd()}\n${menus}`, 'utf8')
}

export async function createPluginHost(): Promise<PluginHost> {
  mkdirSync(join(repoRoot, '.tmp'), { recursive: true })
  const root = mkdtempSync(join(repoRoot, '.tmp/plugin-host-'))
  const appDir = join(root, 'apps/portal')
  const sourcePortal = join(repoRoot, 'apps/portal')
  const port = await freePort()

  cpSync(sourcePortal, appDir, {
    recursive: true,
    filter: (source) => {
      const rel = relative(sourcePortal, source)
      if (!rel) return true
      const first = rel.split(sep)[0]
      return first !== 'node_modules' && first !== 'dist' && first !== 'dist-module'
    },
  })
  cpSync(join(repoRoot, 'tsconfig.base.json'), join(root, 'tsconfig.base.json'))
  writeFileSync(
    join(root, 'package.json'),
    `${JSON.stringify(
      {
        name: 'celerova-plugin-host-test',
        version: '0.0.0',
        private: true,
        type: 'module',
      },
      null,
      2,
    )}\n`,
    'utf8',
  )
  writeFileSync(
    join(root, 'pnpm-workspace.yaml'),
    'packages:\n  - apps/*\n',
    'utf8',
  )
  const nodeModulesLink = process.platform === 'win32' ? 'junction' : 'dir'
  symlinkSync(join(repoRoot, 'node_modules'), join(root, 'node_modules'), nodeModulesLink)
  symlinkSync(
    join(repoRoot, 'apps/portal/node_modules'),
    join(appDir, 'node_modules'),
    nodeModulesLink,
  )

  const applicationConfigPath = join(appDir, 'config/application.dev.yaml')
  const applicationConfig = readFileSync(applicationConfigPath, 'utf8').replace(
    /^ {2}port:\s*3000$/m,
    `  port: ${port}`,
  )
  writeFileSync(applicationConfigPath, applicationConfig, 'utf8')

  addProbeMenus(join(appDir, 'src/server/yaml/sitemap.yaml'))
  mkdirSync(join(root, 'config'), { recursive: true })
  mkdirSync(join(root, 'extensions'), { recursive: true })
  const artifactsDir = join(root, 'artifacts')
  mkdirSync(artifactsDir, { recursive: true })
  writeFileSync(
    join(root, 'config/extensions.portal.yaml'),
    "schemaVersion: '1.0'\nextensions: {}\n",
    'utf8',
  )

  return {
    root,
    appDir,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
    artifactsDir,
  }
}

export function buildBaseModules(): void {
  run('pnpm', ['build:contracts'])
  run('pnpm', ['build:modules'])
}

export function buildProbeFixture(): void {
  run(pactorBin, ['module', 'build', '--dir', fixtureRoot])
  run(process.execPath, [join(fixtureRoot, 'scripts/stage-frontend.mjs')])
  run(tscBin, ['-p', join(fixtureRoot, 'tsconfig.server.json')])
  run(tscBin, ['-p', join(fixtureRoot, 'tsconfig.client.json'), '--noEmit'])
  run(process.execPath, [comlinoBin, 'extension', 'validate', fixtureRoot])
}

function packAndInstall(host: PluginHost, definition: typeof BASE_MODULES[number] | typeof PROBE_MODULE): void {
  const archive = join(host.artifactsDir, definition.archiveName)
  runComlino(host, [
    'extension',
    'pack',
    definition.directory,
    '--format',
    'tgz',
    '--out',
    archive,
  ])
  runComlino(host, [
    'extension',
    'install',
    archive,
    '--format',
    'tgz',
    '--target',
    'portal',
  ])
}

export function installExtensions(host: PluginHost, includeProbe: boolean): ExtensionManifestSummary[] {
  const definitions = includeProbe ? [...BASE_MODULES, PROBE_MODULE] : [...BASE_MODULES]
  for (const definition of definitions) packAndInstall(host, definition)
  return listExtensions(host)
}

export function enableExtensions(
  host: PluginHost,
  ids: readonly string[],
): void {
  for (const id of ids) {
    runComlino(host, ['extension', 'enable', id, '--target', 'portal'])
  }
}

export function disableExtension(host: PluginHost, id: string): void {
  runComlino(host, ['extension', 'disable', id, '--target', 'portal'])
}

export function uninstallExtension(host: PluginHost, id: string): void {
  runComlino(host, ['extension', 'uninstall', id])
}

export function planAndApply(host: PluginHost): void {
  const planPath = join(host.root, 'extensions-plan.json')
  runComlino(host, ['extension', 'plan', '--target', 'portal', '--out', planPath])
  runComlino(host, ['extension', 'apply', planPath])
}

export function listExtensions(host: PluginHost): ExtensionManifestSummary[] {
  const output = runComlino(host, ['--json', 'extension', 'list'])
  return JSON.parse(output) as ExtensionManifestSummary[]
}

export function buildPortal(host: PluginHost): void {
  run(process.execPath, [viteBin, 'build', '--config', join(host.appDir, 'vite.config.ts')], {
    cwd: host.appDir,
  })
  run(tscBin, ['-p', join(host.appDir, 'tsconfig.server.json')], {
    cwd: host.appDir,
  })
}

export function readClientManifest(host: PluginHost): {
  modules: Array<{ id: string; version: string; digest?: string }>
} {
  return JSON.parse(
    readFileSync(join(host.appDir, 'dist/web/comlino-modules.json'), 'utf8'),
  ) as { modules: Array<{ id: string; version: string; digest?: string }> }
}

export function bundledClientSource(host: PluginHost): string {
  const assetsDir = join(host.appDir, 'dist/web/assets')
  return readdirSync(assetsDir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => readFileSync(join(assetsDir, name), 'utf8'))
    .join('\n')
}

export async function startPortal(host: PluginHost): Promise<RunningPortal> {
  const entry = join(host.appDir, 'dist/server/main.js')
  if (!existsSync(entry)) throw new Error(`Portal server bundle is missing: ${entry}`)
  let output = ''
  const child = spawn(process.execPath, [entry], {
    cwd: host.appDir,
    env: {
      ...process.env,
      COMLINO_MASTER_KEY:
        process.env.COMLINO_MASTER_KEY ?? Buffer.alloc(32, 17).toString('base64'),
      PORTAL_AUTH_KEY:
        process.env.PORTAL_AUTH_KEY ?? Buffer.alloc(32, 18).toString('base64'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout?.on('data', (chunk: Buffer) => {
    output += chunk.toString('utf8')
  })
  child.stderr?.on('data', (chunk: Buffer) => {
    output += chunk.toString('utf8')
  })

  let exited: number | null | undefined
  child.once('exit', (code) => {
    exited = code
  })

  const deadline = Date.now() + 45_000
  while (Date.now() < deadline) {
    if (exited !== undefined) {
      throw new Error(`Portal exited before becoming ready (${exited}):\n${output}`)
    }
    try {
      const response = await fetch(`${host.baseUrl}/`)
      if (response.ok) {
        return {
          process: child,
          logs: () => output,
          stop: () => stopProcess(child),
        }
      }
    } catch {
      // Keep polling until the HTTP listener is ready.
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 200))
  }
  await stopProcess(child)
  throw new Error(`Portal did not become ready at ${host.baseUrl}:\n${output}`)
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.killed) return
  await new Promise<void>((resolveExit) => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolveExit()
    }
    child.once('exit', finish)
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish()
    }, 5_000)
    child.kill('SIGTERM')
  })
}

export async function openBrowserSession(
  baseUrl: string,
  login: boolean,
): Promise<BrowserSession> {
  const browser = await chromium.launch({ headless: true })
  const context = await browser.newContext({
    baseURL: baseUrl,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    colorScheme: 'light',
  })
  const page = await context.newPage()
  if (login) await loginAdmin(page, baseUrl)
  return {
    browser,
    context,
    page,
    close: () => browser.close(),
  }
}

export async function loginAdmin(page: Page, baseUrl: string): Promise<void> {
  await page.goto(`${baseUrl}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByPlaceholder('请输入用户名').fill('admin')
  await page.getByPlaceholder('请输入密码').fill('admin123')
  await page.getByRole('button', { name: '登录' }).click()
  await page.waitForURL('**/workspace', { timeout: 20_000 })
  await page.getByText('范围概览', { exact: true }).waitFor({ timeout: 20_000 })
}

export async function csrfHeaders(
  context: BrowserContext,
  baseUrl: string,
): Promise<Record<string, string>> {
  const cookies = await context.cookies(baseUrl)
  const csrf = cookies.find((cookie) => cookie.name === 'celerova_csrf')?.value
  return csrf ? { 'x-comlino-csrf': decodeURIComponent(csrf) } : {}
}

export function sourceSnapshot(): Record<string, string> {
  const roots = [
    'apps/portal/src',
    'packages/console/src',
    'packages/contracts/src',
    'packages/prototype-api/src',
  ]
  const hashes: Record<string, string> = {}
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name)
      if (entry.isDirectory()) {
        walk(full)
      } else if (entry.isFile()) {
        const key = relative(repoRoot, full).split(sep).join('/')
        hashes[key] = createHash('sha256').update(readFileSync(full)).digest('hex')
      }
    }
  }
  for (const root of roots) walk(join(repoRoot, root))
  return hashes
}

export function artifactFiles(host: PluginHost, id: string): string[] {
  const root = join(host.root, 'extensions', id)
  if (!existsSync(root)) return []
  const files: string[] = []
  const walk = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const full = join(directory, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile()) files.push(relative(host.root, full))
    }
  }
  walk(root)
  return files.sort()
}

export function disposePluginHost(host: PluginHost): void {
  rmSync(host.root, { recursive: true, force: true })
}

export function probeFixturePath(...parts: string[]): string {
  return join(fixtureRoot, ...parts)
}

export function describeArtifactPath(host: PluginHost, id: string, version: string): string {
  return join(host.root, 'extensions', id, version)
}

export function extensionArchivePath(host: PluginHost, name: string): string {
  return join(host.artifactsDir, name)
}
