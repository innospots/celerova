import { ValidationError } from '../store/errors';
import {
  addTaskRelation,
  deleteTaskRelation,
  getTaskRelationsView,
  listTaskChildren,
  setTaskParent,
  type RelationType,
} from '../store/relation-store';
import { getLabelIdsForTask } from '../store/label-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toApiRow, toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function expectedVersionOf(body: Record<string, unknown>): number {
  if (typeof body.expectedVersion !== 'number' || !Number.isFinite(body.expectedVersion)) {
    throw new ValidationError('expected_version_required');
  }
  return body.expectedVersion;
}

export function createRelationHandlers(deps: {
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

  const handleSetParent = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body) || !('parentId' in body)) throw new ValidationError('invalid_parent_id');
      if (body.parentId !== null && typeof body.parentId !== 'string') throw new ValidationError('invalid_parent_id');
      const row = setTaskParent(db, {
        taskId, actorId, parentId: body.parentId as string | null, expectedVersion: expectedVersionOf(body),
      });
      return { status: 200, body: { task: toApiRow(row, getLabelIdsForTask(db, row.id)) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListChildren = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: listTaskChildren(db, { taskId, actorId }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetRelations = (taskId: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      return { status: 200, body: getTaskRelationsView(db, { taskId, actorId }) };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleAddRelation = (taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body) || typeof body.targetTaskId !== 'string') throw new ValidationError('invalid_target_task');
      const result = addTaskRelation(db, {
        taskId, actorId, targetTaskId: body.targetTaskId, type: body.type as RelationType | undefined,
      });
      return { status: result.created ? 201 : 200, body: { relation: result.relation, created: result.created } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleRemoveRelation = (taskId: string, relationId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      deleteTaskRelation(db, { taskId, relationId, actorId, expectedVersion: expectedVersionOf(plain) });
      return { status: 200, body: { ok: true, id: relationId } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return { handleSetParent, handleListChildren, handleGetRelations, handleAddRelation, handleRemoveRelation };
}
