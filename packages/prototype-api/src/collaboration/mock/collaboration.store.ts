import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import {
  appendActivity,
  optionalString,
  requireTask,
  requiredText,
} from '../../shared/domain.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'
import {
  activityToApi,
  commentToApi,
  commentTreeToApi,
  enrichedRelationToApi,
  relationToApi,
} from '../../shared/serializers.js'

export class CollaborationStore {
  constructor(private readonly store: PrototypeStore) {}

  listComments(taskId: string, query: Record<string, unknown>): Record<string, unknown> {
    requireTask(this.store, taskId)
    const scope = optionalString(query.scope)
    const includeDeleted = query.includeDeleted === true || query.includeDeleted === 'true'
    const comments = includeDeleted || scope === 'all'
      ? this.store.db.comment
          .filter((row) => row.task_id === taskId)
          .sort((left, right) => String(left.created_at).localeCompare(String(right.created_at)))
          .map((row) => commentToApi(this.store, row))
      : commentTreeToApi(this.store, taskId)
    return {
      comments,
      rowCount: this.store.db.comment.filter(
        (row) => row.task_id === taskId && (includeDeleted || !row.deleted_at),
      ).length,
    }
  }

  createComment(
    taskId: string,
    actorId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    requireTask(this.store, taskId)
    const text = requiredText(body.body ?? body.content ?? body.text, 'body')
    const parentCommentId = optionalString(body.parentCommentId)
    if (parentCommentId) {
      const parent = findById(this.store.db.comment, parentCommentId)
      if (!parent || parent.task_id !== taskId) invalid('parentCommentId', '父评论不存在')
    }
    const timestamp = this.store.now()
    const row: Record<string, any> = {
      id: `cm_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      task_id: taskId,
      parent_comment_id: parentCommentId ?? null,
      body: text,
      kind: optionalString(body.kind) ?? 'user',
      created_by: actorId,
      created_at: timestamp,
      updated_at: timestamp,
      edited_at: null,
      deleted_at: null,
      version: 1,
    }
    this.store.db.comment.push(row)
    const mentionIds = new Set<string>()
    if (Array.isArray(body.mentionPrincipalIds)) {
      for (const id of body.mentionPrincipalIds.map(String)) {
        if (findById(this.store.db.principal, id)) mentionIds.add(id)
      }
    }
    if (Array.isArray(body.mentions)) {
      for (const raw of body.mentions) {
        const value = String(raw)
        const principal = this.store.db.principal.find(
          (entry) => entry.id === value || entry.name === value,
        )
        if (principal) mentionIds.add(String(principal.id))
      }
    }
    for (const principalId of mentionIds) {
      this.store.db.comment_mention.push({
        comment_id: row.id,
        principal_id: principalId,
        created_at: timestamp,
      })
    }
    appendActivity(this.store, taskId, 'comment.created', actorId, {
      commentId: row.id,
      preview: text.slice(0, 80),
    })
    const wokenRun = this.store.db.run.find(
      (run) => run.task_id === taskId && run.status === 'waiting_input',
    )
    if (wokenRun && mentionIds.has(String(wokenRun.bot_principal_id))) {
      wokenRun.status = 'running'
      wokenRun.version = Number(wokenRun.version ?? 1) + 1
      wokenRun.updated_at = timestamp
    }
    return {
      comment: commentToApi(this.store, row),
      wokenRunId: wokenRun?.id ?? null,
    }
  }

  updateComment(
    taskId: string,
    commentId: string,
    actorId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    requireTask(this.store, taskId)
    const row = this.findComment(taskId, commentId)
    if (row.deleted_at) invalid('commentId', '已删除的评论不能编辑')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const text = requiredText(body.body ?? body.content, 'body')
    const timestamp = this.store.now()
    this.store.db.comment_revision.push({
      id: `crv_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      comment_id: commentId,
      body: row.body,
      edited_by: actorId,
      edited_at: timestamp,
      revision_no: this.store.db.comment_revision.filter((revision) => revision.comment_id === commentId).length + 1,
    })
    row.body = text
    row.edited_at = timestamp
    row.updated_at = timestamp
    row.version = Number(row.version ?? 1) + 1
    appendActivity(this.store, taskId, 'comment.updated', actorId, { commentId })
    return { comment: commentToApi(this.store, row) }
  }

  deleteComment(
    taskId: string,
    commentId: string,
    actorId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    requireTask(this.store, taskId)
    const row = this.findComment(taskId, commentId)
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const timestamp = this.store.now()
    row.deleted_at = timestamp
    row.updated_at = timestamp
    row.version = Number(row.version ?? 1) + 1
    appendActivity(this.store, taskId, 'comment.deleted', actorId, { commentId })
    return { ok: true, comment: commentToApi(this.store, row) }
  }

  commentHistory(taskId: string, commentId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    this.findComment(taskId, commentId)
    const revisions = this.store.db.comment_revision
      .filter((row) => row.comment_id === commentId)
      .sort((left, right) => Number(left.revision_no ?? 0) - Number(right.revision_no ?? 0))
      .map((row) => ({
        id: row.id,
        commentId: row.comment_id,
        body: row.body,
        editedBy: row.edited_by,
        editedAt: row.edited_at,
        revisionNo: Number(row.revision_no ?? 1),
      }))
    return { revisions }
  }

  listWatchers(taskId: string, actorId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const watchers = this.store.db.task_participant
      .filter((row) => row.task_id === taskId && row.role === 'watcher')
      .map((row) => {
        const principal = findById(this.store.db.principal, row.principal_id)
        return {
          id: row.principal_id,
          principalId: row.principal_id,
          name: principal?.name ?? row.principal_id,
          kind: principal?.kind ?? 'user',
          role: 'watcher',
          events: JSON.parse(String(row.events_json ?? '[]')),
          createdAt: row.created_at,
        }
      })
    return {
      watchers,
      isWatching: watchers.some((watcher) => watcher.principalId === actorId),
    }
  }

  watch(taskId: string, actorId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const existing = this.store.db.task_participant.find(
      (row) => row.task_id === taskId && row.principal_id === actorId && row.role === 'watcher',
    )
    if (!existing) {
      this.store.db.task_participant.push({
        task_id: taskId,
        principal_id: actorId,
        role: 'watcher',
        events_json: JSON.stringify(['comment', 'mention', 'status', 'update']),
        created_at: this.store.now(),
      })
    }
    return { ok: true, watching: true }
  }

  unwatch(taskId: string, actorId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    this.store.db.task_participant = this.store.db.task_participant.filter(
      (row) => !(row.task_id === taskId && row.principal_id === actorId && row.role === 'watcher'),
    )
    return { ok: true, watching: false }
  }

  listActivity(taskId: string, query: Record<string, unknown>): Record<string, unknown> {
    requireTask(this.store, taskId)
    const limit = Math.max(1, Math.min(200, Math.trunc(Number(query.limit ?? 50))))
    const offset = Math.max(0, Math.trunc(Number(query.offset ?? 0)))
    const rows = this.store.db.activity
      .filter((row) => row.task_id === taskId)
      .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
    return {
      activities: rows.slice(offset, offset + limit).map(activityToApi),
      rowCount: rows.length,
    }
  }

  listRelations(taskId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const relations = this.store.db.relation
      .filter((row) => row.source_task_id === taskId || row.target_task_id === taskId)
      .map((row) => enrichedRelationToApi(this.store, row, taskId))
    return { relations, rowCount: relations.length }
  }

  createRelation(
    taskId: string,
    actorId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    requireTask(this.store, taskId)
    const targetTaskId = requiredText(
      body.targetTaskId ?? body.relatedTaskId ?? body.taskId,
      'targetTaskId',
    )
    if (targetTaskId === taskId) invalid('targetTaskId', '任务不能与自身建立关系')
    requireTask(this.store, targetTaskId)
    const type = requiredText(body.type ?? 'relates_to', 'type')
    if (!/^[a-z][a-z0-9_:-]*$/i.test(type)) invalid('type', '关系类型不合法')
    const duplicate = this.store.db.relation.find((row) => {
      if (row.type !== type) return false
      if (type === 'relates_to') {
        return (
          (row.source_task_id === taskId && row.target_task_id === targetTaskId) ||
          (row.source_task_id === targetTaskId && row.target_task_id === taskId)
        )
      }
      return row.source_task_id === taskId && row.target_task_id === targetTaskId
    })
    if (duplicate) invalid('targetTaskId', '任务关系已存在')
    const timestamp = this.store.now()
    const row: Record<string, any> = {
      id: `rel_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      source_task_id: taskId,
      target_task_id: targetTaskId,
      type,
      version: 1,
      created_by: actorId,
      created_at: timestamp,
    }
    this.store.db.relation.push(row)
    appendActivity(this.store, taskId, 'relation.created', actorId, {
      relationId: row.id,
      targetTaskId,
      type,
    })
    return {
      relation: { ...relationToApi(row), ...enrichedRelationToApi(this.store, row, taskId) },
      created: true,
    }
  }

  deleteRelation(taskId: string, relationId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const row = findById(this.store.db.relation, relationId)
    if (!row || (row.source_task_id !== taskId && row.target_task_id !== taskId)) {
      notFound('任务关系不存在')
    }
    this.store.db.relation = this.store.db.relation.filter((entry) => entry.id !== relationId)
    return { ok: true, id: relationId }
  }

  private findComment(taskId: string, commentId: string): Record<string, any> {
    const row = findById(this.store.db.comment, commentId)
    if (!row || row.task_id !== taskId) notFound('评论不存在')
    return row
  }
}
