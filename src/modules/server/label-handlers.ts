import { TaskNotFoundError, ValidationError } from '../store/errors';
import {
  createLabel,
  getLabelIdsForTask,
  getLabelsForTask,
  labelToApi,
  listLabels,
  setTaskLabelsInTransaction,
  updateLabel,
} from '../store/label-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import { getVisibleTaskContext } from '../store/task-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toApiRow, toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createLabelHandlers(deps: {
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

  const handleListLabels = (opts?: { includeArchived?: boolean }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: { labels: listLabels(db, { workspaceId, includeArchived: opts?.includeArchived }).map(labelToApi) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateLabel = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const record = createLabel(db, {
        workspaceId,
        actorId,
        name: typeof body.name === 'string' ? body.name : '',
        colorToken: body.colorToken as string | undefined,
      });
      return { status: 201, body: { label: labelToApi({ record, taskCount: 0 }) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateLabel = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      const record = updateLabel(db, {
        workspaceId, labelId: id, actorId, expectedVersion: body.expectedVersion,
        name: body.name as string | undefined,
        colorToken: body.colorToken as string | undefined,
        lifecycle: body.lifecycle as 'active' | 'archived' | undefined,
      });
      return { status: 200, body: { label: labelToApi({ record }) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetTaskLabels = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!getVisibleTaskContext(db, taskId, actorId)) throw new TaskNotFoundError(taskId);
      return { status: 200, body: { labels: getLabelsForTask(db, taskId).map((r) => labelToApi({ record: r })) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleSetTaskLabels = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
        throw new ValidationError('expected_version_required');
      }
      if (!Array.isArray(body.labelIds)) throw new ValidationError('invalid_label_ids');
      const result = setTaskLabelsInTransaction(db, {
        taskId, actorId, labelIds: body.labelIds as string[], expectedVersion: body.expectedVersion,
      });
      return {
        status: 200,
        body: {
          task: toApiRow(result.row, getLabelIdsForTask(db, result.row.id)),
          labels: result.labels.map((r) => labelToApi({ record: r })),
        },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleListLabels, handleCreateLabel, handleUpdateLabel, handleGetTaskLabels, handleSetTaskLabels };
}
