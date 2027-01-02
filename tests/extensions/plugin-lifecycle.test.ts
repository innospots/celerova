// @vitest-environment node

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { request } from '@playwright/test'
import { expect, it } from 'vitest'
import {
  artifactFiles,
  buildBaseModules,
  buildPortal,
  buildProbeFixture,
  bundledClientSource,
  createPluginHost,
  csrfHeaders,
  disableExtension,
  disposePluginHost,
  enableExtensions,
  installExtensions,
  listExtensions,
  openBrowserSession,
  planAndApply,
  readClientManifest,
  sourceSnapshot,
  startPortal,
  uninstallExtension,
  type BrowserSession,
  type RunningPortal,
} from './plugin-host.js'

const PROBE_ID = 'test.celerova.probe'

it(
  'installs, enables, disables and uninstalls the full-stack probe extension without touching base sources',
  async () => {
    const before = sourceSnapshot()
    const host = await createPluginHost()
    let server: RunningPortal | undefined
    let browserSession: BrowserSession | undefined

    try {
      buildBaseModules()
      buildProbeFixture()

      const installed = installExtensions(host, true)
      expect(installed.map((item) => item.id)).toEqual(
        expect.arrayContaining(['celerova.console', 'celerova.prototype-api', PROBE_ID]),
      )
      enableExtensions(host, ['celerova.console', 'celerova.prototype-api', PROBE_ID])
      planAndApply(host)
      expect(readFileSync(join(host.root, 'config/extensions.portal.lock.yaml'), 'utf8')).toContain(
        PROBE_ID,
      )

      buildPortal(host)
      const enabledModules = readClientManifest(host).modules.map((module) => module.id)
      expect(enabledModules).toContain(PROBE_ID)
      expect(bundledClientSource(host)).toContain('probe-overview')

      server = await startPortal(host)

      const anonymous = await request.newContext({ baseURL: host.baseUrl })
      try {
        expect((await anonymous.get('/api/v1/probe-items')).status()).toBe(401)
      } finally {
        await anonymous.dispose()
      }

      browserSession = await openBrowserSession(host.baseUrl, true)
      const page = browserSession.page

      await page.locator('a[href="/probe/overview"]').waitFor({ timeout: 15_000 })
      expect(await page.locator('a[href="/probe/overview"]').count()).toBe(1)

      await page.goto(`${host.baseUrl}/probe/overview`)
      await page.getByTestId('probe-overview').waitFor({ timeout: 15_000 })
      await page.getByText('固定探针示例').waitFor({ timeout: 15_000 })
      await page.getByLabel('探针名称').fill('生命周期探针')
      await page.getByRole('button', { name: '创建探针' }).click()
      await page.getByText('生命周期探针', { exact: true }).waitFor({ timeout: 15_000 })

      await page.reload()
      await page.getByText('生命周期探针', { exact: true }).waitFor({ timeout: 15_000 })

      const listResponse = await browserSession.context.request.get(
        `${host.baseUrl}/api/v1/probe-items`,
      )
      expect(listResponse.status()).toBe(200)
      expect(JSON.stringify(await listResponse.json())).toContain('生命周期探针')

      const headers = await csrfHeaders(browserSession.context, host.baseUrl)
      const invalidResponse = await browserSession.context.request.post(
        `${host.baseUrl}/api/v1/probe-items`,
        { headers, data: { name: '   ' } },
      )
      expect(invalidResponse.status()).toBe(400)

      await page.goto(`${host.baseUrl}/probe/settings`)
      await page
        .getByText('探针 DSL 页面', { exact: true })
        .first()
        .waitFor({ timeout: 15_000 })
      await page.getByText('生命周期探针', { exact: true }).waitFor({ timeout: 15_000 })

      await page.goto(`${host.baseUrl}/tasks/detail?taskId=seed-1`)
      await page.getByTestId('task-detail-right').waitFor({ timeout: 15_000 })
      const slot = page.getByTestId('probe-task-detail-slot')
      await slot.waitFor({ timeout: 15_000 })
      expect(await slot.innerText()).toContain('seed-1')

      await page.goto(`${host.baseUrl}/workspace`)
      await page.getByText('范围概览', { exact: true }).waitFor({ timeout: 15_000 })
      await page.goto(`${host.baseUrl}/messages`)
      await page.getByTestId('notification-center-view').waitFor({ timeout: 15_000 })

      expect(sourceSnapshot()).toEqual(before)

      await browserSession.close()
      browserSession = undefined
      await server.stop()
      server = undefined

      disableExtension(host, PROBE_ID)
      planAndApply(host)
      const disabledLock = readFileSync(
        join(host.root, 'config/extensions.portal.lock.yaml'),
        'utf8',
      )
      expect(disabledLock).not.toContain(PROBE_ID)

      buildPortal(host)
      const disabledModules = readClientManifest(host).modules.map((module) => module.id)
      expect(disabledModules).not.toContain(PROBE_ID)
      expect(bundledClientSource(host)).not.toContain('probe-overview')

      server = await startPortal(host)
      browserSession = await openBrowserSession(host.baseUrl, true)
      const disabledPage = browserSession.page

      await disabledPage.goto(`${host.baseUrl}/workspace`)
      await disabledPage.getByText('范围概览', { exact: true }).waitFor({ timeout: 15_000 })
      expect(await disabledPage.locator('a[href="/probe/overview"]').count()).toBe(0)

      expect(
        (
          await browserSession.context.request.get(`${host.baseUrl}/api/v1/probe-items`)
        ).status(),
      ).toBe(404)
      expect(
        (
          await browserSession.context.request.get(
            `${host.baseUrl}/api/pages/${encodeURIComponent(`${PROBE_ID}:overview`)}`,
          )
        ).status(),
      ).toBe(404)

      await disabledPage.goto(`${host.baseUrl}/probe/overview`)
      await disabledPage.waitForLoadState('networkidle')
      expect(await disabledPage.getByTestId('probe-overview').count()).toBe(0)

      await disabledPage.goto(`${host.baseUrl}/tasks/detail?taskId=seed-1`)
      await disabledPage.getByTestId('task-detail-right').waitFor({ timeout: 15_000 })
      expect(await disabledPage.getByTestId('probe-task-detail-slot').count()).toBe(0)

      await disabledPage.goto(`${host.baseUrl}/messages`)
      await disabledPage.getByTestId('notification-center-view').waitFor({ timeout: 15_000 })

      await browserSession.close()
      browserSession = undefined
      await server.stop()
      server = undefined

      uninstallExtension(host, PROBE_ID)
      expect(
        readFileSync(join(host.root, 'config/extensions.portal.lock.yaml'), 'utf8'),
      ).not.toContain(PROBE_ID)
      expect(
        readFileSync(join(host.root, 'config/extensions.portal.yaml'), 'utf8'),
      ).not.toContain(PROBE_ID)
      expect(artifactFiles(host, PROBE_ID)).toEqual([])
      expect(listExtensions(host).map((item) => item.id)).not.toContain(PROBE_ID)

      buildPortal(host)
      expect(readClientManifest(host).modules.map((module) => module.id)).not.toContain(PROBE_ID)
      server = await startPortal(host)
      browserSession = await openBrowserSession(host.baseUrl, true)
      await browserSession.page.goto(`${host.baseUrl}/workspace`)
      await browserSession.page
        .getByText('范围概览', { exact: true })
        .waitFor({ timeout: 15_000 })
      expect(
        (
          await browserSession.context.request.get(`${host.baseUrl}/api/v1/workspace`)
        ).status(),
      ).toBe(200)
      expect(sourceSnapshot()).toEqual(before)
    } finally {
      await browserSession?.close().catch(() => undefined)
      await server?.stop().catch(() => undefined)
      disposePluginHost(host)
    }
  },
  240_000,
)
