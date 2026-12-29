import path from "node:path";

import {
  getCollaborationHandlersForActor,
  getDefaultProjectHandlers,
  getDefaultTaskDatabase,
  getDefaultTaskHandlers as getRootTaskHandlers,
  getFieldHandlersForActor,
  getLabelHandlersForActor,
  getMemberHandlersForActor,
  getMilestoneHandlersForActor,
  getNavigationHandlersForActor,
  getNotificationHandlersForActor,
  getProjectHandlersForActor,
  getReviewHandlersForActor,
  getSavedQueryHandlersForActor,
  getTaskHandlersForActor,
} from "../../../../src/modules/server/default-handlers";
import { resolveRequestActorId } from "../../../../src/modules/server/session-actor";

function resolveSharedDbPath(): string {
  if (process.env.TASK_DB_PATH) return process.env.TASK_DB_PATH;
  return path.resolve(process.cwd(), "../../.data/tasks.sqlite");
}

function syncDbPath() {
  process.env.TASK_DB_PATH = resolveSharedDbPath();
}

export function getShellTaskHandlers() {
  syncDbPath();
  return getRootTaskHandlers();
}

export function getShellProjectHandlers() {
  syncDbPath();
  return getDefaultProjectHandlers();
}

export function getShellHandlersForRequest(request: Request) {
  syncDbPath();
  const resolved = resolveRequestActorId(request, "session-required");
  if (!resolved.ok) return resolved;
  getDefaultTaskDatabase();
  return {
    ok: true as const,
    actorId: resolved.actorId,
    task: getTaskHandlersForActor(resolved.actorId),
    project: getProjectHandlersForActor(resolved.actorId),
    field: getFieldHandlersForActor(resolved.actorId),
    member: getMemberHandlersForActor(resolved.actorId),
    milestone: getMilestoneHandlersForActor(resolved.actorId),
    collaboration: getCollaborationHandlersForActor(resolved.actorId),
    notifications: getNotificationHandlersForActor(resolved.actorId),
    label: getLabelHandlersForActor(resolved.actorId),
    savedQuery: getSavedQueryHandlersForActor(resolved.actorId),
    navigation: getNavigationHandlersForActor(resolved.actorId),
    review: getReviewHandlersForActor(resolved.actorId),
  };
}
