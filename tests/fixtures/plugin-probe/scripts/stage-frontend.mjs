import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const sourceConfig = JSON.parse(readFileSync(join(root, 'pactor.module.json'), 'utf8'))
const builtModule = join(root, 'dist-module')
const frontendRoot = join(root, 'dist', 'frontend')

if (!existsSync(join(builtModule, 'manifest.json'))) {
  throw new Error('dist-module/manifest.json 不存在，请先执行 pactor module build')
}

rmSync(frontendRoot, { recursive: true, force: true })
mkdirSync(frontendRoot, { recursive: true })
cpSync(builtModule, join(frontendRoot, 'dist-module'), { recursive: true })

const clientExists = existsSync(join(builtModule, 'client', 'index.js'))
const stylesExist = existsSync(join(builtModule, 'client', 'index.css'))

const stagedPackage = {
  name: packageJson.name,
  version: packageJson.version,
  private: true,
  type: 'module',
  exports: {
    './manifest': './dist-module/manifest.json',
    ...(clientExists ? { './client': './client/index.js' } : {}),
    ...(stylesExist ? { './styles.css': './client/index.css' } : {}),
  },
  files: ['dist-module'],
}

const stagedDescriptor = {
  id: sourceConfig.id,
  name: sourceConfig.name,
  basePath: sourceConfig.basePath,
  yamlRoot: 'dist-module/dsl',
  sitemap: 'sitemap.yaml',
  ...(clientExists ? { clientEntry: 'dist-module/client/index.js' } : {}),
  ...(sourceConfig.target ? { target: sourceConfig.target } : {}),
  ...(sourceConfig.access ? { access: sourceConfig.access } : {}),
}

writeFileSync(
  join(frontendRoot, 'package.json'),
  `${JSON.stringify(stagedPackage, null, 2)}\n`,
  'utf8',
)
writeFileSync(
  join(frontendRoot, 'pactor.module.json'),
  `${JSON.stringify(stagedDescriptor, null, 2)}\n`,
  'utf8',
)
