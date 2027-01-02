import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import type { Row } from '../../shared/prototype-state.js'
import { projectMembers, requiredText } from '../../shared/domain.js'
import { projectToApi } from '../../shared/serializers.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'

export class ProjectStore {
  constructor(private readonly store: PrototypeStore) {}

  list(query: Record<string, unknown>): Record<string, unknown> {
    const includeArchived = query.includeArchived === true || query.includeArchived === 'true'
    const projects = this.store.db.project
      .filter((project) => includeArchived || project.status === 'active')
      .map(projectToApi)
    return { projects, total: projects.length }
  }

  create(actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const name = requiredText(body.name, 'name')
    const visibility = body.visibility === 'public' ? 'public' : 'private'
    const ownerId = typeof body.ownerId === 'string' && body.ownerId ? body.ownerId : actorId
    if (!findById(this.store.db.principal, ownerId)) invalid('ownerId', '项目负责人不存在')
    const timestamp = this.store.now()
    const row: Row = {
      id: `proj_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      name,
      owner_id: ownerId,
      visibility,
      product_line: typeof body.productLine === 'string' && body.productLine ? body.productLine : null,
      status: 'active',
      version: 1,
      created_at: timestamp,
      updated_at: timestamp,
    }
    this.store.db.project.push(row)
    for (const principalId of new Set([ownerId, actorId])) {
      this.store.db.project_member.push({
        project_id: row.id,
        principal_id: principalId,
        role: 'admin',
        created_at: timestamp,
      })
    }
    return { project: projectToApi(row) }
  }

  get(projectId: string): Record<string, unknown> {
    const row = findById(this.store.db.project, projectId)
    if (!row) notFound('项目不存在')
    return { project: projectToApi(row) }
  }

  update(projectId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.project, projectId)
    if (!row) notFound('项目不存在')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if ('name' in body) row.name = requiredText(body.name, 'name')
    if ('visibility' in body) {
      if (body.visibility !== 'public' && body.visibility !== 'private') invalid('visibility', '项目可见范围不合法')
      row.visibility = body.visibility
    }
    if ('productLine' in body) {
      row.product_line = typeof body.productLine === 'string' && body.productLine ? body.productLine : null
    }
    if ('status' in body) {
      if (body.status !== 'active' && body.status !== 'archived') invalid('status', '项目状态不合法')
      row.status = body.status
    }
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    return { project: projectToApi(row) }
  }

  members(projectId: string): Record<string, unknown> {
    const project = findById(this.store.db.project, projectId)
    if (!project) notFound('项目不存在')
    return {
      projectId,
      members: projectMembers(this.store, projectId).map((entry) => ({
        id: entry.principalId,
        name: entry.name,
        kind: entry.kind,
        role: entry.role,
      })),
    }
  }

  addMember(projectId: string, body: Record<string, unknown>): Record<string, unknown> {
    const project = findById(this.store.db.project, projectId)
    if (!project) notFound('项目不存在')
    const principalId = typeof body.principalId === 'string' ? body.principalId : ''
    const principal = findById(this.store.db.principal, principalId)
    if (!principal) invalid('principalId', '成员不存在')
    const role = body.role
    if (role !== 'admin' && role !== 'editor' && role !== 'viewer') {
      invalid('role', '项目成员角色不合法')
    }
    const existing = this.store.db.project_member.find(
      (entry) => entry.project_id === projectId && entry.principal_id === principalId,
    )
    if (existing) existing.role = role
    else {
      this.store.db.project_member.push({
        project_id: projectId,
        principal_id: principalId,
        role,
        created_at: this.store.now(),
      })
    }
    return { ok: true, projectId, principalId, role }
  }
}
