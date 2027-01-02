import {
  getCookieNames,
  readCookie,
  switchScope,
} from '@comlino/ui-modules'
import { portalTransport } from './http-adapter.js'

let currentTenant: string | undefined
let currentWorkspace: string | undefined

export function activeTenant(): string | undefined {
  return currentTenant
}

export function activeWorkspace(): string | undefined {
  return currentWorkspace
}

async function readJson<T>(url: string): Promise<T | undefined> {
  try {
    return (await portalTransport.adapter.request({
      method: 'GET',
      url,
    })) as T | undefined
  } catch {
    return undefined
  }
}

function firstActive<T extends { status: string }>(
  rows: T[] | undefined,
): T | undefined {
  if (!Array.isArray(rows)) return undefined
  return rows.find((row) => row.status === 'ACTIVE') ?? rows[0]
}

export async function resolveActiveScope(): Promise<void> {
  const tenants = await readJson<Array<{ id: string; status: string }>>('/api/tenants')
  const tenant = firstActive(tenants)
  if (!tenant) return

  if (readCookie(getCookieNames().tenant) !== tenant.id) {
    if (!(await switchScope({ tenantId: tenant.id })).ok) return
  }
  currentTenant = tenant.id

  const workspaces = await readJson<Array<{ id: string; status: string }>>('/api/workspaces')
  const cookieWorkspaceId = readCookie(getCookieNames().workspace)
  const workspace =
    (cookieWorkspaceId !== undefined
      ? (workspaces ?? []).find((row) => row.id === cookieWorkspaceId)
      : undefined) ?? firstActive(workspaces)
  if (!workspace) return

  if (cookieWorkspaceId !== workspace.id) {
    const switched = await switchScope({
      tenantId: tenant.id,
      workspaceId: workspace.id,
    })
    if (!switched.ok) return
  }
  currentWorkspace = workspace.id
}
