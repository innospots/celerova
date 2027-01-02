// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const packageRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const pagesRoot = join(packageRoot, 'src/pages')

const EXPECTED_PAGES = [
  { id: 'workspace', path: '/workspace', title: '工作台', component: 'WorkspacePage' },
  { id: 'projects', path: '/projects', title: '项目', component: 'ProjectsPage' },
  { id: 'task-board', path: '/tasks/board', title: '任务视图', component: 'TaskBoardPage' },
  { id: 'task-detail', path: '/tasks/detail', title: '任务详情', component: 'TaskDetailPage' },
  { id: 'milestones', path: '/milestones', title: '里程碑', component: 'MilestonesPage' },
  { id: 'messages', path: '/messages', title: '消息', component: 'MessagesPage' },
  { id: 'members', path: '/members', title: '成员', component: 'MembersPage' },
  { id: 'task-settings', path: '/tasks/settings', title: '配置中心', component: 'TaskSettingsPage' },
  { id: 'appearance', path: '/settings/themes', title: '外观与主题', component: 'AppearancePage' },
] as const

function pageFile(id: string): string {
  return join(pagesRoot, `${id}.page.yaml`)
}

describe('console module page routing', () => {
  it('declares the Pactor module manifest and host-maintained extension metadata', () => {
    const moduleManifest = JSON.parse(
      readFileSync(join(packageRoot, 'pactor.module.json'), 'utf8'),
    ) as Record<string, unknown>
    expect(moduleManifest).toMatchObject({
      id: 'celerova.console',
      basePath: '/console',
      yamlRoot: 'src/pages',
      sitemap: 'sitemap.yaml',
      clientEntry: 'src/clients/index.tsx',
      target: 'innospots-web-shell@3',
    })
    const extension = readFileSync(join(packageRoot, 'extension.yaml'), 'utf8')
    expect(extension).toContain('id: celerova.console')
    expect(extension).toContain("package: '@celerova/console'")
    expect(extension).toContain('version: 0.1.0')
  })

  it('keeps every local page in sitemap with matching route, title and component', () => {
    const sitemap = readFileSync(join(pagesRoot, 'sitemap.yaml'), 'utf8')
    expect(sitemap).toContain('id: celerova-console')
    expect(sitemap).toContain('resourceType: sitemap')
    expect(sitemap).not.toContain('menu:')
    for (const page of EXPECTED_PAGES) {
      expect(sitemap).toContain(`- id: ${page.id}`)
      expect(sitemap).toContain(`path: ${page.path}`)
      expect(sitemap).toContain(`title: ${page.title}`)
      expect(existsSync(pageFile(page.id)), page.id).toBe(true)
      const pageYaml = readFileSync(pageFile(page.id), 'utf8')
      expect(pageYaml).toContain(`id: ${page.id}`)
      expect(pageYaml).toContain(`title: ${page.title}`)
      expect(pageYaml).toContain(`type: ${page.component}`)
      expect(pageYaml).toMatch(/access:\s*\n\s+type: resource/)
      expect(pageYaml).toContain('resource: celerova.')
    }
  })

  it('exposes all page components from the module client entry', () => {
    const entry = readFileSync(join(packageRoot, 'src/clients/index.tsx'), 'utf8')
    for (const page of EXPECTED_PAGES) {
      expect(entry).toContain(`export function ${page.component}()`)
      expect(entry).toMatch(new RegExp(`\\b${page.component}[,:]`))
    }
  })

  it('does not retain legacy routing or server imports in client source', () => {
    const files: string[] = []
    const walk = (directory: string): void => {
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        const full = join(directory, entry.name)
        if (entry.isDirectory()) walk(full)
        else if (/\.(?:ts|tsx)$/.test(entry.name)) files.push(full)
      }
    }
    walk(join(packageRoot, 'src'))
    const source = files.map((file) => readFileSync(file, 'utf8')).join('\n')
    expect(source).not.toMatch(/from ['"]next\//)
    expect(source).not.toMatch(/@celerova\/prototype-api/)
    expect(source).not.toMatch(/\bfetch\s*\(/)
    expect(source).not.toMatch(/\bisMock\b/)
  })
})
