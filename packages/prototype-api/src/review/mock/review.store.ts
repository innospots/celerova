import type { PrototypeStore } from '../../shared/prototype-store.js'
import { findById } from '../../shared/prototype-store.js'
import { appendActivity, optionalString, requireTask, requiredText } from '../../shared/domain.js'
import { assertExpectedVersion, invalid, notFound } from '../../shared/errors.js'
import { artifactToApi, reviewToApi, taskToApi } from '../../shared/serializers.js'
import type { Row } from '../../shared/prototype-state.js'

const REVIEW_STATUSES = new Set([
  'pending',
  'in_review',
  'approved',
  'changes_requested',
  'rejected',
  'withdrawn',
])

export class ReviewStore {
  constructor(private readonly store: PrototypeStore) {}

  private transitionTaskToCategory(
    task: Row,
    category: 'active' | 'review' | 'done',
    timestamp: string,
  ): void {
    const target = this.store.config.statusScheme.statuses.find(
      (status) => status.category === category && status.enabled !== false,
    )
    if (!target || task.status_id === target.id) return
    task.status_id = target.id
    task.status_category = target.category
    task.version = Number(task.version ?? 1) + 1
    task.updated_at = timestamp
    if (category === 'done') {
      task.completed_at = timestamp
    } else if (task.completed_at) {
      task.completed_at = null
    }
  }

  private withdrawPendingReviews(taskId: string, timestamp: string): string[] {
    const withdrawn: string[] = []
    for (const row of this.store.db.review) {
      if (row.task_id !== taskId || row.status !== 'pending') continue
      row.status = 'withdrawn'
      row.decision = null
      row.decided_by = null
      row.decided_at = timestamp
      row.updated_at = timestamp
      row.version = Number(row.version ?? 1) + 1
      withdrawn.push(String(row.id))
    }
    return withdrawn
  }

  listReviews(taskId: string, query: Record<string, unknown>): Record<string, unknown> {
    requireTask(this.store, taskId)
    const status = optionalString(query.status)
    const reviews = this.store.db.review
      .filter((row) => row.task_id === taskId)
      .filter((row) => !status || row.status === status)
      .sort((left, right) => String(right.created_at).localeCompare(String(left.created_at)))
      .map((row) => reviewToApi(this.store, row))
    return { reviews, rowCount: reviews.length }
  }

  createReview(taskId: string, actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const task = requireTask(this.store, taskId)
    const artifactId = optionalString(body.artifactId)
    let artifact: Record<string, any> | undefined
    if (artifactId) {
      artifact = findById(this.store.db.artifact, artifactId)
      if (!artifact || artifact.task_id !== taskId) invalid('artifactId', '交付物不存在')
    } else {
      artifact = this.store.db.artifact
        .filter((row) => row.task_id === taskId)
        .sort(
          (left, right) =>
            Number(right.artifact_version ?? 0) - Number(left.artifact_version ?? 0),
        )[0]
      if (!artifact) invalid('artifactId', '请先提交交付版本')
    }
    const pending = this.store.db.review.find(
      (row) => row.task_id === taskId && row.status === 'pending',
    )
    if (pending) invalid('artifactId', '当前任务已有待审核记录')
    const reviewerId = optionalString(body.reviewerId) ?? null
    if (reviewerId && !findById(this.store.db.principal, reviewerId)) {
      invalid('reviewerId', '审核人不存在')
    }
    const timestamp = this.store.now()
    const row: Record<string, any> = {
      id: `rev_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      task_id: taskId,
      artifact_id: artifactId ?? null,
      artifact_version: Number(artifact.artifact_version ?? 1),
      run_id: optionalString(body.runId) ?? artifact?.run_id ?? null,
      criteria: optionalString(body.criteria) ?? '请核对交付物是否满足任务验收标准',
      reviewer_id: reviewerId,
      status: 'pending',
      decision: null,
      review_note: '',
      decided_by: null,
      created_by: actorId,
      created_at: timestamp,
      updated_at: timestamp,
      decided_at: null,
      version: 1,
    }
    row.artifact_id = String(artifact.id)
    this.store.db.review.push(row)
    this.transitionTaskToCategory(task, 'review', timestamp)
    appendActivity(this.store, taskId, 'review.created', actorId, {
      reviewId: row.id,
      artifactId: row.artifact_id,
    })
    return { review: reviewToApi(this.store, row), task: taskToApi(this.store, task) }
  }

  updateReview(
    taskId: string,
    reviewId: string,
    actorId: string,
    body: Record<string, unknown>,
  ): Record<string, unknown> {
    const task = requireTask(this.store, taskId)
    const row = findById(this.store.db.review, reviewId)
    if (!row || row.task_id !== taskId) notFound('审核记录不存在')
    if ('expectedVersion' in body) assertExpectedVersion(row, body)
    const requestedStatus = optionalString(body.status) ?? optionalString(body.decision)
    if (requestedStatus) {
      const normalized =
        requestedStatus === 'approve'
          ? 'approved'
          : requestedStatus === 'reject'
            ? 'rejected'
            : requestedStatus === 'request_changes'
              ? 'changes_requested'
              : requestedStatus
      if (!REVIEW_STATUSES.has(normalized)) invalid('status', '审核状态不合法')
      row.status = normalized
      if (['approved', 'changes_requested', 'rejected'].includes(normalized)) {
        if (
          normalized === 'changes_requested' &&
          !optionalString(body.reviewNote ?? body.note)
        ) {
          invalid('reviewNote', '退回修改时必须填写审核意见')
        }
        row.decision = normalized
        row.decided_by = actorId
        row.decided_at = this.store.now()
      } else if (normalized === 'withdrawn') {
        row.decision = null
        row.decided_by = null
        row.decided_at = null
      }
    }
    if ('reviewNote' in body || 'note' in body) {
      row.review_note =
        optionalString(body.reviewNote ?? body.note) ?? ''
    }
    if ('criteria' in body) row.criteria = requiredText(body.criteria, 'criteria')
    if ('reviewerId' in body) {
      const reviewerId = requiredText(body.reviewerId, 'reviewerId')
      if (!findById(this.store.db.principal, reviewerId)) invalid('reviewerId', '审核人不存在')
      row.reviewer_id = reviewerId
    }
    row.version = Number(row.version ?? 1) + 1
    const timestamp = this.store.now()
    row.updated_at = timestamp
    if (row.status === 'approved') {
      this.transitionTaskToCategory(task, 'done', timestamp)
    } else if (row.status === 'changes_requested') {
      this.transitionTaskToCategory(task, 'active', timestamp)
    }
    appendActivity(this.store, taskId, 'review.updated', actorId, {
      reviewId,
      status: row.status,
      decision: row.decision,
    })
    return { review: reviewToApi(this.store, row), task: taskToApi(this.store, task) }
  }

  listArtifacts(taskId: string): Record<string, unknown> {
    requireTask(this.store, taskId)
    const artifacts = this.store.db.artifact
      .filter((row) => row.task_id === taskId)
      .sort(
        (left, right) =>
          Number(right.artifact_version ?? 0) - Number(left.artifact_version ?? 0),
      )
      .map(artifactToApi)
    return { artifacts, rowCount: artifacts.length }
  }

  createArtifact(taskId: string, actorId: string, body: Record<string, unknown>): Record<string, unknown> {
    const task = requireTask(this.store, taskId)
    const title = optionalString(body.title) ?? String(task.title)
    const existing = this.store.db.artifact.filter((row) => row.task_id === taskId)
    const nextVersion =
      Math.max(0, ...existing.map((row) => Number(row.artifact_version ?? 1))) + 1
    const links = Array.isArray(body.links)
      ? body.links.map(String).map((value) => value.trim()).filter(Boolean)
      : Array.isArray(body.linkList)
        ? body.linkList.map(String).map((value) => value.trim()).filter(Boolean)
        : []
    const timestamp = this.store.now()
    const withdrawnReviewIds = this.withdrawPendingReviews(taskId, timestamp)
    const row: Record<string, any> = {
      id: `art_${this.store.nextSequence().toString(36).padStart(8, '0')}`,
      workspace_id: this.store.workspaceId(),
      task_id: taskId,
      artifact_version: nextVersion,
      title,
      summary: optionalString(body.summary) ?? '',
      links_json: JSON.stringify(links),
      run_id: optionalString(body.runId) ?? null,
      submitted_by: optionalString(body.submittedBy) ?? actorId,
      created_at: timestamp,
    }
    this.store.db.artifact.push(row)
    appendActivity(this.store, taskId, 'artifact.created', actorId, {
      artifactId: row.id,
      version: nextVersion,
      title,
      withdrawnReviewIds,
    })
    const submitForReview =
      body.submitForReview === true || body.submitForReview === 'true'
    if (submitForReview) {
      const result = this.createReview(taskId, actorId, {
        artifactId: row.id,
        ...(optionalString(body.criteria)
          ? { criteria: body.criteria }
          : {}),
        ...(optionalString(body.reviewerId)
          ? { reviewerId: body.reviewerId }
          : {}),
        ...(optionalString(body.runId) ? { runId: body.runId } : {}),
      })
      return {
        artifact: artifactToApi(row),
        review: result.review ?? null,
        task: result.task,
      }
    }
    return { artifact: artifactToApi(row), review: null, task: taskToApi(this.store, task) }
  }
}
