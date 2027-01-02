import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import type { Row } from '../../shared/prototype-state.js'
import { requiredText } from '../../shared/domain.js'
import { labelToApi, taskToApi } from '../../shared/serializers.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'
import { requireTask } from '../../shared/domain.js'

export class LabelStore {
  constructor(private readonly store: PrototypeStore) {}

  list(query: Record<string, unknown>): Record<string, unknown> {
    const includeArchived = query.includeArchived === true || query.includeArchived === 'true'
    return {
      labels: this.store.db.label
        .filter((label) => includeArchived || label.lifecycle !== 'archived')
        .map((label) => labelToApi(this.store, label)),
    }
  }

  create(body: Record<string, unknown>): Record<string, unknown> {
    const name = requiredText(body.name, 'name')
    const timestamp = this.store.now()
    const row: Row = {
      id: `lbl_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      name,
      color_token: typeof body.colorToken === 'string' && body.colorToken ? body.colorToken : 'gray',
      lifecycle: 'active',
      version: 1,
      created_by: 'u-1',
      created_at: timestamp,
      updated_at: timestamp,
    }
    this.store.db.label.push(row)
    return { label: labelToApi(this.store, row) }
  }

  update(labelId: string, body: Record<string, unknown>): Record<string, unknown> {
    const row = findById(this.store.db.label, labelId)
    if (!row) notFound('标签不存在')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    if ('name' in body) row.name = requiredText(body.name, 'name')
    if ('colorToken' in body && typeof body.colorToken === 'string' && body.colorToken) {
      row.color_token = body.colorToken
    }
    if ('lifecycle' in body) {
      if (body.lifecycle !== 'active' && body.lifecycle !== 'archived') invalid('lifecycle', '标签状态不合法')
      row.lifecycle = body.lifecycle
    }
    row.version = Number(row.version ?? 1) + 1
    row.updated_at = this.store.now()
    return { label: labelToApi(this.store, row) }
  }

  getForTask(taskId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const links = this.store.db.task_label.filter((link) => link.task_id === taskId)
    const labels = links
      .map((link) => findById(this.store.db.label, link.label_id))
      .filter((label): label is Row => Boolean(label))
      .map((label) => labelToApi(this.store, label))
    return { labels, labelIds: labels.map((label) => String(label.id)) }
  }

  replaceForTask(taskId: string, body: Record<string, unknown>): Record<string, unknown> {
    const task = requireTask(this.store, taskId)
    if ('expectedVersion' in body) assertExpectedVersion(task, body)
    if (!Array.isArray(body.labelIds)) invalid('labelIds', 'labelIds 必须是数组')
    const unique = [...new Set(body.labelIds.map(String))]
    for (const labelId of unique) {
      if (!findById(this.store.db.label, labelId)) invalid('labelIds', `标签不存在：${labelId}`)
    }
    this.store.db.task_label = this.store.db.task_label.filter((link) => link.task_id !== taskId)
    const timestamp = this.store.now()
    for (const labelId of unique) {
      this.store.db.task_label.push({ task_id: taskId, label_id: labelId, created_at: timestamp })
    }
    task.version = Number(task.version ?? 1) + 1
    task.updated_at = timestamp
    const labels = unique.map((id) => labelToApi(this.store, findById(this.store.db.label, id)!))
    return {
      task: taskToApi(this.store, task),
      labels,
      labelIds: unique,
    }
  }
}
