import { existsSync, mkdirSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ConfigService, loadApplicationConfig, type ConfigLoadOptions } from '@comlino/core/config'
import { ComlinoApplication, type ComlinoComponentDefinition } from '@comlino/core/runtime'
import { loadDeployment } from '@comlino/extensions'
import { createPortalPreset, type PortalPresetOptions } from '@comlino/portal'

export const appRoot = fileURLToPath(new URL('../..', import.meta.url))

export const celerovaTenant = {
  code: 'celerova-demo',
  name: 'Celerova 演示团队',
  type: 'TEAM',
} as const

export interface CreatePortalAppOptions {
  root?: string
  configFiles?: ConfigLoadOptions['files']
  configOverrides?: ConfigLoadOptions['overrides']
  listen?: boolean
  createSchema?: boolean
  loadExtensions?: boolean
  serveClient?: boolean
  memory?: boolean
  middleware?: PortalPresetOptions['middleware']
}

export async function createPortalApp(
  options: CreatePortalAppOptions = {},
): Promise<ComlinoApplication> {
  const root = resolve(options.root ?? appRoot)
  const config = await loadApplicationConfig({
    root,
    ...(options.configFiles !== undefined ? { files: options.configFiles } : {}),
    ...(options.configOverrides !== undefined ? { overrides: options.configOverrides } : {}),
  })

  const connection = config.database?.connection
  const databaseFile =
    connection !== undefined && 'filename' in connection
      ? connection.filename
      : undefined
  if (config.database?.driver === 'sqlite' && typeof databaseFile === 'string') {
    const resolvedFile = isAbsolute(databaseFile)
      ? databaseFile
      : resolve(root, databaseFile)
    mkdirSync(dirname(resolvedFile), { recursive: true })
  }

  const deployment =
    options.loadExtensions === false
      ? undefined
      : await loadDeployment({
          root,
          target: 'portal',
          database: config.database?.driver ?? 'sqlite',
          frameworkVersion: '0.5.2',
          cordisVersion: '4.0.0-rc.14',
          pactorVersion: '1.82.0',
          allowUnsigned: config.application.profile !== 'prod',
          ...(config.extensionsRoot !== undefined ? { storeRoot: config.extensionsRoot } : {}),
          ...(config.extensionsFile !== undefined ? { desiredPath: config.extensionsFile } : {}),
          ...(config.lockFile !== undefined ? { lockPath: config.lockFile } : {}),
          verifyLock: config.application.profile === 'prod',
        }).catch((error: unknown) => {
          const message = error instanceof Error ? error.message : String(error)
          throw new Error(`Extension deployment failed: ${message}`)
        })

  const clientRoot = config.web?.clientRoot
  if (options.serveClient === true) {
    if (clientRoot === undefined) throw new Error('serveClient requires web.clientRoot')
    if (!existsSync(join(clientRoot, 'index.html'))) {
      throw new Error(`Client bundle missing at ${clientRoot}; run "pnpm build" first`)
    }
  }

  const preset = createPortalPreset({
    applicationId: config.application.id,
    listen: options.listen ?? true,
    profile: 'single',
    capabilities: { project: true },
    tenant: celerovaTenant,
    ...(deployment !== undefined ? { moduleDigests: deployment.moduleDigests } : {}),
    ...(options.serveClient === true && clientRoot !== undefined
      ? { static: { root: clientRoot, spa: true, index: 'index.html' } }
      : {}),
    ...(options.middleware !== undefined ? { middleware: options.middleware } : {}),
  })

  const components: ComlinoComponentDefinition[] = [
    ...preset.components,
    ...(deployment?.components ?? []),
  ]

  return new ComlinoApplication({
    applicationId: config.application.id,
    realm: 'portal',
    target: 'portal',
    config: new ConfigService(config, root),
    sources: [preset.source, ...(deployment?.sources ?? [])],
    components,
    core: {
      database: {
        createSchema: options.createSchema ?? config.application.profile === 'dev',
        ...(options.memory !== undefined ? { memory: options.memory } : {}),
        entities: preset.entities,
      },
      security: {
        keyProvider: { type: 'environment', reference: 'COMLINO_MASTER_KEY' },
        authKeyRef: 'PORTAL_AUTH_KEY',
      },
    },
  })
}
