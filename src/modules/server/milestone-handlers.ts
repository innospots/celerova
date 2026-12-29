import { MilestoneNotFoundError, ValidationError } from '../store/errors';
import {
  addTasksToMilestone,
  archiveMilestone,
  computeMilestoneHealth,
  computeMilestoneSummary,
  createMilestone,
  getMilestoneRecord,
  listMilestoneTasks,
  listTaskMilestoneLinks,
  listVisibleMilestones,
  removeTaskFromMilestone,
  updateMilestone,
  updateMilestoneTaskLink,
  type MilestoneLifecycle,
  type MilestoneRecord,
} from '../store/milestone-store';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { canReadProject, getPrincipalStatus, getProjectById, getWorkspaceRole } from '../store/organization-store';
import { createTaskInTransaction } from '../store/task-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { DEFAULT_SCHEME } from './presets';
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

export function createMilestoneHandlers(deps: {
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

  const getReadableMilestone = (id: string): MilestoneRecord | null => {
    const record = getMilestoneRecord(db, id);
    if (!record || record.workspaceId !== workspaceId) return null;
    const project = getProjectById(db, record.projectId);
    if (!project || project.status !== 'active' || !canReadProject(db, project, actorId)) return null;
    return record;
  };

  const serializeMilestone = (record: MilestoneRecord): Record<string, unknown> => {
    const summary = computeMilestoneSummary(db, record.id);
    const health = computeMilestoneHealth(record, summary);
    return {
      id: record.id,
      workspaceId: record.workspaceId,
      projectId: record.projectId,
      title: record.title,
      goal: record.goal,
      ownerId: record.ownerId,
      targetDate: record.targetDay,
      targetDay: record.targetDay,
      lifecycle: record.lifecycle,
      acceptanceCriteria: record.acceptanceCriteria,
      acceptanceMode: record.acceptanceMode,
      membershipMode: record.membershipMode,
      acceptanceVersion: record.acceptanceVersion,
      acceptanceSnapshot: record.acceptanceSnapshot,
      version: record.version,
      createdBy: record.createdBy,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      archivedAt: record.archivedAt,
      summary,
      health,
    };
  };

  const handleListMilestones = (opts?: { projectId?: string; includeArchived?: boolean }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const list = listVisibleMilestones(db, {
        workspaceId, actorId, projectId: opts?.projectId, includeArchived: opts?.includeArchived,
      });
      return { status: 200, body: { milestones: list.map(serializeMilestone) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleCreateMilestone = (body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const projectId = body.projectId === undefined ? 'proj-default' : body.projectId;
      if (typeof projectId !== 'string' || !projectId) throw new ValidationError('invalid_project_id');
      let taskIds: string[] | undefined;
      if (body.taskIds !== undefined) {
        if (!Array.isArray(body.taskIds) || !body.taskIds.every((t) => typeof t === 'string')) {
          throw new ValidationError('invalid_task_ids');
        }
        taskIds = body.taskIds as string[];
      }
      const record = createMilestone(db, {
        workspaceId,
        projectId,
        actorId,
        title: typeof body.title === 'string' ? body.title : '',
        goal: body.goal === undefined ? undefined : String(body.goal),
        targetDay: (body.targetDay ?? body.targetDate) as string | null | undefined,
        ownerId: body.ownerId as string | null | undefined,
        acceptanceCriteria: body.acceptanceCriteria === undefined ? undefined : String(body.acceptanceCriteria),
        acceptanceMode: body.acceptanceMode as 'manual' | 'auto' | undefined,
        taskIds,
      });
      return { status: 201, body: { milestone: serializeMilestone(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleGetMilestone = (id: string): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const record = getReadableMilestone(id);
    if (!record) return { status: 404, body: { error: 'not_found' } };
    return { status: 200, body: { milestone: serializeMilestone(record) } };
  };

  const handleUpdateMilestone = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const expectedVersion = expectedVersionOf(body);
      if (!getReadableMilestone(id)) throw new MilestoneNotFoundError(id);
      const record = updateMilestone(db, {
        milestoneId: id,
        actorId,
        expectedVersion,
        title: body.title as string | undefined,
        goal: body.goal as string | undefined,
        targetDay: (body.targetDay !== undefined ? body.targetDay : body.targetDate) as string | null | undefined,
        ownerId: body.ownerId as string | null | undefined,
        acceptanceCriteria: body.acceptanceCriteria as string | undefined,
        acceptanceMode: body.acceptanceMode as 'manual' | 'auto' | undefined,
        lifecycle: body.lifecycle as MilestoneLifecycle | undefined,
      });
      return { status: 200, body: { milestone: serializeMilestone(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleArchiveMilestone = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      const expectedVersion = expectedVersionOf(plain);
      if (!getReadableMilestone(id)) throw new MilestoneNotFoundError(id);
      const record = archiveMilestone(db, { milestoneId: id, actorId, expectedVersion });
      return { status: 200, body: { ok: true, milestone: serializeMilestone(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleListMilestoneTasks = (id: string, opts?: { category?: string }): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    const record = getReadableMilestone(id);
    if (!record) return { status: 404, body: { error: 'not_found' } };
    try {
      const rows = listMilestoneTasks(db, id, { category: opts?.category });
      const links = new Map(listTaskMilestoneLinks(db, id).map((l) => [l.taskId, l]));
      return {
        status: 200,
        body: {
          rows: rows.map((r) => ({ ...toApiRow(r), milestoneLink: links.get(r.id) ?? null })),
          rowCount: rows.length,
          milestone: serializeMilestone(record),
        },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleAddMilestoneTasks = (id: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const expectedVersion = expectedVersionOf(body);
      const record = getReadableMilestone(id);
      if (!record) throw new MilestoneNotFoundError(id);
      let taskIds: string[] | undefined;
      if (body.taskIds !== undefined) {
        if (!Array.isArray(body.taskIds) || !body.taskIds.every((t) => typeof t === 'string')) throw new ValidationError('invalid_task_ids');
        taskIds = body.taskIds as string[];
      }
      let newTasks: Array<{ title: string }> | undefined;
      if (body.newTasks !== undefined) {
        if (!Array.isArray(body.newTasks)) throw new ValidationError('invalid_new_tasks');
        newTasks = body.newTasks.map((item) => {
          if (!isPlainObject(item)) throw new ValidationError('invalid_new_tasks');
          return { title: String(item.title ?? '') };
        });
      }
      const result = addTasksToMilestone(db, {
        milestoneId: id,
        actorId,
        expectedVersion,
        taskIds,
        primary: body.primary as boolean | undefined,
        newTasks,
        quickTaskFactory: (title) =>
          createTaskInTransaction(db, {
            workspaceId, projectId: record.projectId, typeId: 'Task', title, actorId, scheme: DEFAULT_SCHEME,
          }).row.id,
      });
      return {
        status: 200,
        body: { ok: true, milestone: serializeMilestone(result.record), linkedTaskIds: result.linkedTaskIds },
      };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleUpdateMilestoneTask = (id: string, taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_body');
      const expectedVersion = expectedVersionOf(body);
      if (!getReadableMilestone(id)) throw new MilestoneNotFoundError(id);
      const record = updateMilestoneTaskLink(db, {
        milestoneId: id,
        taskId,
        actorId,
        expectedVersion,
        primary: body.primary as boolean | undefined,
        required: body.required as boolean | undefined,
        exempted: body.exempted as boolean | undefined,
        exemptReason: body.exemptReason as string | undefined,
      });
      return { status: 200, body: { ok: true, milestone: serializeMilestone(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handleRemoveMilestoneTask = (id: string, taskId: string, body: unknown): HandlerResult => {
    const unauth = authError();
    if (unauth) return unauth;
    try {
      const plain = isPlainObject(body) ? body : {};
      const expectedVersion = expectedVersionOf(plain);
      if (!getReadableMilestone(id)) throw new MilestoneNotFoundError(id);
      const record = removeTaskFromMilestone(db, { milestoneId: id, taskId, actorId, expectedVersion });
      return { status: 200, body: { ok: true, milestone: serializeMilestone(record) } };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  return {
    handleListMilestones,
    handleCreateMilestone,
    handleGetMilestone,
    handleUpdateMilestone,
    handleArchiveMilestone,
    handleListMilestoneTasks,
    handleAddMilestoneTasks,
    handleUpdateMilestoneTask,
    handleRemoveMilestoneTask,
  };
}
