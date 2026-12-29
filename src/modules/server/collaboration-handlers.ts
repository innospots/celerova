import { ValidationError } from '../store/errors';
import {
  createComment,
  deleteComment,
  editComment,
  getCommentHistory,
  listCommentsTree,
  listTaskActivity,
  listWatchers,
  setWatcher,
} from '../store/collaboration-store';
import { resumeWaitingInputRunForFeedback } from '../store/run-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expectedVersionOf(body: Record<string, unknown>): number {
  if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
    throw new ValidationError('expected_version_required');
  }
  return body.expectedVersion;
}

function mentionsOf(body: Record<string, unknown>): string[] | undefined {
  if (body.mentions === undefined) return undefined;
  if (!Array.isArray(body.mentions) || !body.mentions.every((m) => typeof m === 'string')) {
    throw new ValidationError('invalid_mentions');
  }
  return body.mentions as string[];
}

export function createCollaborationHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const authError = (): HandlerResult | null => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    return null;
  };

  const handleListComments = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: { comments: listCommentsTree(db, { taskId, actorId }) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateComment = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const comment = createComment(db, {
        workspaceId,
        taskId,
        actorId,
        body: typeof body.body === 'string' ? body.body : '',
        parentCommentId: body.parentCommentId as string | null | undefined,
        mentions: mentionsOf(body),
      });
      let wokenRunId: string | null = null;
      try {
        const wake = resumeWaitingInputRunForFeedback(db, {
          taskId, actorId, commentId: comment.id,
        });
        if (wake.woken) wokenRunId = wake.runId ?? null;
      } catch {
        wokenRunId = null;
      }
      return { status: 201, body: { comment, wokenRunId } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateComment = (taskId: string, commentId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const comment = editComment(db, {
        commentId,
        taskId,
        actorId,
        body: typeof body.body === 'string' ? body.body : '',
        expectedVersion: expectedVersionOf(body),
        mentions: mentionsOf(body),
      });
      return { status: 200, body: { comment } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleDeleteComment = (taskId: string, commentId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      const comment = deleteComment(db, {
        commentId, taskId, actorId, expectedVersion: expectedVersionOf(plain),
      });
      return { status: 200, body: { ok: true, comment } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetCommentHistory = (taskId: string, commentId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: getCommentHistory(db, { commentId, taskId, actorId }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListWatchers = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: listWatchers(db, { taskId, actorId }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleWatch = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      if (plain.events !== undefined && !Array.isArray(plain.events)) throw new ValidationError('invalid_subscription_events');
      const result = setWatcher(db, { taskId, actorId, events: plain.events as string[] | undefined, watching: true });
      return { status: 200, body: { ok: true, ...result } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUnwatch = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const result = setWatcher(db, { taskId, actorId, watching: false });
      return { status: 200, body: { ok: true, ...result } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListActivity = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const activities = listTaskActivity(db, { taskId, actorId });
      return { status: 200, body: { activities, rowCount: activities.length } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return {
    handleListComments,
    handleCreateComment,
    handleUpdateComment,
    handleDeleteComment,
    handleGetCommentHistory,
    handleListWatchers,
    handleWatch,
    handleUnwatch,
    handleListActivity,
  };
}
