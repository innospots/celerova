import { ValidationError } from '../store/errors';
import {
  artifactToApi,
  createArtifactVersion,
  decideReview,
  listArtifactsForTask,
  listReviewsWithArtifacts,
  reviewToApi,
  submitReview,
  type ReviewDecision,
} from '../store/review-store';
import { getLabelIdsForTask } from '../store/label-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from './presets';
import { toApiRow, toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createReviewHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;
  const schemeForType = (typeId: string) => PRESET_SCHEMES_BY_TYPE[typeId] ?? DEFAULT_SCHEME;

  const authError = (): HandlerResult | null => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return null;
  };

  const principalName = (id: string | null): string | null => {
    if (!id) return null;
    const row = db.prepare('SELECT name FROM principal WHERE id = ?').get(id) as { name: string } | undefined;
    return row?.name ?? id;
  };

  const taskApi = (row: Parameters<typeof toApiRow>[0]) => toApiRow(row, getLabelIdsForTask(db, row.id));

  const handleListArtifacts = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const list = listArtifactsForTask(db, { taskId, actorId });
      return {
        status: 200,
        body: { artifacts: list.map(artifactToApi), latestVersion: list[0]?.artifactVersion ?? 0 },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateArtifact = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const result = createArtifactVersion(db, {
        workspaceId, taskId, actorId, schemeForType,
        title: body.title === undefined ? undefined : String(body.title),
        summary: body.summary === undefined ? undefined : String(body.summary),
        links: body.links,
        runId: (body.runId as string | null | undefined) ?? undefined,
        submitForReview: body.submitForReview === true,
        reviewerId: body.reviewerId as string | undefined,
        criteria: body.criteria as string | undefined,
      });
      return {
        status: 201,
        body: {
          artifact: artifactToApi(result.artifact),
          review: result.review ? reviewToApi(result.review) : null,
          task: taskApi(result.row),
        },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListReviews = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const list = listReviewsWithArtifacts(db, { taskId, actorId });
      return {
        status: 200,
        body: {
          reviews: list.map(({ review, artifact }) => ({
            ...reviewToApi(review),
            artifact: artifact ? artifactToApi(artifact) : null,
            reviewerName: principalName(review.reviewerId),
            decidedByName: principalName(review.decidedBy),
          })),
        },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleSubmitReview = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const result = submitReview(db, {
        workspaceId, taskId, actorId, schemeForType,
        artifactId: body.artifactId as string | undefined,
        reviewerId: body.reviewerId as string | undefined,
        criteria: body.criteria as string | undefined,
      });
      return { status: 201, body: { review: reviewToApi(result.review), task: taskApi(result.row) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleDecideReview = (taskId: string, reviewId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      if (typeof body.decision !== 'string') throw new ValidationError('invalid_review_decision');
      // 注意：绝不在此处读取或透传客户端传入的 skipReviewGuard
      const result = decideReview(db, {
        workspaceId, taskId, reviewId, actorId,
        decision: body.decision as ReviewDecision,
        reviewNote: body.reviewNote as string | undefined,
        expectedVersion: body.expectedVersion,
        schemeForType,
      });
      return { status: 200, body: { review: reviewToApi(result.review), task: taskApi(result.row) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListArtifacts, handleCreateArtifact, handleListReviews, handleSubmitReview, handleDecideReview };
}
