import type { Context } from 'cordis'
import type { DatabaseService } from '@comlino/core/database'
import {
  TenantService,
  WorkspaceEntity,
  WorkspaceMemberEntity,
} from '@comlino/console'
import { bootstrapPortal, type BootstrapSummary } from '@comlino/portal'
import { appRoot, celerovaTenant } from './app.js'

export interface BootstrapCelerovaPortalOptions {
  root?: string
  tenant?: {
    code?: string
    name?: string
    type?: 'PERSONAL' | 'TEAM' | 'ORGANIZATION' | 'ENTERPRISE' | 'OTHER'
  }
  workspaceCode?: string
  workspaceName?: string
}

async function ensureDemoWorkspace(
  context: Context,
  tenantCode: string,
  workspaceCode: string,
  workspaceName: string,
): Promise<void> {
  const tenants = context.get('tenants') as TenantService | undefined
  const database = context.get('database') as DatabaseService | undefined
  if (!tenants || !database) return

  const tenant = await tenants.findByCode(tenantCode)
  if (!tenant) return

  const workspaces = database.boundaryRepository(WorkspaceEntity, { tenantId: tenant.id })
  let workspace = await workspaces.findOne({ code: workspaceCode })
  if (!workspace) {
    workspace = await workspaces.create({
      code: workspaceCode,
      name: workspaceName,
      status: 'ACTIVE',
    })
  }

  const memberships = await tenants.memberships(tenant.id)
  for (const membership of memberships) {
    if (membership.status !== 'ACTIVE') continue
    const members = database.boundaryRepository(WorkspaceMemberEntity, {
      tenantId: tenant.id,
      workspaceId: workspace.workspaceId,
    })
    const existing = await members.findOne({ userId: membership.userId })
    if (!existing) await members.create({ userId: membership.userId })
  }
}

export async function bootstrapCelerovaPortal(
  context: Context,
  options: BootstrapCelerovaPortalOptions = {},
): Promise<BootstrapSummary> {
  const tenant = options.tenant ?? celerovaTenant
  const summary = await bootstrapPortal(context, {
    root: options.root ?? appRoot,
    tenantMode: 'single',
    tenant,
  })

  await ensureDemoWorkspace(
    context,
    tenant.code ?? celerovaTenant.code,
    options.workspaceCode ?? 'main',
    options.workspaceName ?? 'Celerova 主工作区',
  )
  return summary
}
