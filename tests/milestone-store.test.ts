import { afterEach, describe, expect, it } from 'vitest';

import type { StatusSchemeDefinition } from '@celerova/task-core';
import { openTaskDatabase, seedTaskRow, transitionTaskInTransaction, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import {
  addTasksToMilestone,
  archiveMilestone,
  computeMilestoneHealth,
  computeMilestoneSummary,
  createMilestone,
  getMilestoneRecord,
  listMilestoneTasks,
  listVisibleMilestones,
  removeTaskFromMilestone,
  updateMilestone,
  updateMilestoneTaskLink,
} from '../src/modules/store/milestone-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

const TEST_SCHEME: StatusSchemeDefinition = {
  id: 'scheme-test-ms',
  defaultStatus: 'todo',
  statuses: [
    { id: 'todo', label: '待处理', name: '待处理', category: 'todo', enabled: true } as never,
    { id: 'done', label: '完成', name: '完成', category: 'done', enabled: true } as never,
  ],
  transitions: [{ from: 'todo', to: 'done', enabled: true } as never],
};

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-viewer', role: 'member' });
  const project = createProjectRecord(db, { workspaceId: 'ws-default', name: 'M Proj', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-viewer', role: 'viewer' });
  const otherProject = createProjectRecord(db, { workspaceId: 'ws-default', name: 'Other P', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });

  const mkTask = (id: string, extra?: Record<string, unknown>) =>
    seedTaskRow(db, { id, title: id, statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: project.id, ...extra });
  const mkOtherTask = (id: string) =>
    seedTaskRow(db, { id, title: id, statusId: 'todo', statusCategory: 'todo', priority: 'normal', projectId: otherProject.id });

  return { db, project, otherProject, mkTask, mkOtherTask };
}

describe('里程碑创建、权限与任务归集', () => {
  it('创建默认值与字段校验、viewer 不能创建、私有项目不可见时列表过滤', () => {
    const { db, project, otherProject, mkTask } = setup();
    const ms = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'V1 发布' });
    expect(ms.lifecycle).toBe('not_started');
    expect(ms.version).toBe(1);
    expect(ms.acceptanceMode).toBe('manual');
    expect(ms.ownerId).toBe('u-demo-1');
    expect(ms.targetDay).toBeNull();

    expect(() => createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: '  ' })).toThrow(/title/);
    expect(() => createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'X', targetDay: '2026-02-30' })).toThrow(/targetDay/);
    expect(() => createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-viewer', title: 'viewer 不能建' })).toThrow(/forbidden|Permission/);

    const otherMs = createMilestone(db, { workspaceId: 'ws-default', projectId: otherProject.id, actorId: 'u-demo-1', title: 'Other Private MS' });
    expect(listVisibleMilestones(db, { workspaceId: 'ws-default', actorId: 'u-viewer' }).map((m) => m.id)).not.toContain(otherMs.id);
    expect(listVisibleMilestones(db, { workspaceId: 'ws-default', actorId: 'u-viewer', projectId: project.id }).map((m) => m.id)).toContain(ms.id);
    mkTask('mt-visible-check');
  });

  it('跨项目任务拒绝归集；多里程碑关联但主里程碑唯一并自动替换', () => {
    const { db, project, otherProject, mkTask, mkOtherTask } = setup();
    mkTask('t1');
    mkOtherTask('t-other');
    const m1 = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'M1' });
    const m2 = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'M2' });

    expect(() =>
      addTasksToMilestone(db, { milestoneId: m1.id, actorId: 'u-demo-1', expectedVersion: 1, taskIds: ['t-other'] }),
    ).toThrow(/task_not_in_project/);

    addTasksToMilestone(db, { milestoneId: m1.id, actorId: 'u-demo-1', expectedVersion: 1, taskIds: ['t1'], primary: true });
    addTasksToMilestone(db, { milestoneId: m2.id, actorId: 'u-demo-1', expectedVersion: 1, taskIds: ['t1'] });

    const links1 = db.prepare("SELECT * FROM milestone_task WHERE task_id = 't1'").all() as Array<{ milestone_id: string; relation_role: string }>;
    expect(links1).toHaveLength(2);
    expect(links1.find((l) => l.milestone_id === m1.id)!.relation_role).toBe('primary');
    expect(links1.find((l) => l.milestone_id === m2.id)!.relation_role).toBe('member');

    const m2Fresh = getMilestoneRecord(db, m2.id)!;
    updateMilestoneTaskLink(db, { milestoneId: m2.id, taskId: 't1', actorId: 'u-demo-1', expectedVersion: m2Fresh.version, primary: true });
    const afterPrimary = db.prepare("SELECT milestone_id, relation_role FROM milestone_task WHERE task_id = 't1'").all() as Array<{ milestone_id: string; relation_role: string }>;
    expect(afterPrimary.filter((r) => r.relation_role === 'primary')).toEqual([{ milestone_id: m2.id, relation_role: 'primary' }]);
    void otherProject;
  });
});

describe('汇总指标、健康度、生命周期与验收快照', () => {
  it('精确汇总：有效数排除已豁免取消，未豁免取消留分母，逾期/工作量/健康度按优先级计算', () => {
    const { db, project, mkTask } = setup();
    mkTask('a1', { statusCategory: 'done', dueDay: '2026-12-10', estimate: 5 });
    mkTask('a2', { statusCategory: 'active', dueDay: '2026-12-20', estimate: 3 }); // 逾期
    mkTask('a3', { statusCategory: 'review', dueDay: '2027-01-05', estimate: null });
    mkTask('a4', { statusCategory: 'canceled', dueDay: '2026-12-18' }); // 未豁免取消
    mkTask('a5', { statusCategory: 'canceled' }); // 豁免

    let ms = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'Metrics', targetDay: '2027-01-20' });
    ms = addTasksToMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, taskIds: ['a1', 'a2', 'a3', 'a4', 'a5'] }).record;

    expect(() =>
      updateMilestoneTaskLink(db, { milestoneId: ms.id, taskId: 'a5', actorId: 'u-demo-1', expectedVersion: getMilestoneRecord(db, ms.id)!.version, exempted: true }),
    ).toThrow(/exempt_reason_required/);

    ms = updateMilestoneTaskLink(db, { milestoneId: ms.id, taskId: 'a5', actorId: 'u-demo-1', expectedVersion: getMilestoneRecord(db, ms.id)!.version, exempted: true, exemptReason: '范围裁剪已确认' });
    const sum = computeMilestoneSummary(db, ms.id, '2026-12-29');
    expect(sum.totalCount).toBe(5);
    expect(sum.effectiveTotal).toBe(4);
    expect(sum.completedCount).toBe(1);
    expect(sum.completionRate).toBeCloseTo(0.25);
    expect(sum.byCategory).toEqual({ todo: 0, active: 1, waiting: 0, review: 1, blocked: 0, done: 1, canceled: 1 });
    expect(sum.overdueCount).toBe(1);
    expect(sum.unscheduledCount).toBe(0); // a3 未排期? a3 有 dueDay 2027-01-05 -> 未排期是 a5? a5 被豁免排除，a4 canceled 排除 -> 0
    expect(sum.unexemptedCanceledCount).toBe(1);
    expect(sum.estimatedCount).toBe(2);
    expect(sum.unestimatedCount).toBe(2);
    expect(sum.estimateSum).toBe(8);

    expect(computeMilestoneHealth(ms, sum, '2026-12-29').level).toBe('overdue');
    db.prepare("UPDATE task SET due_day = '2027-01-05' WHERE id = 'a2'").run();
    const sum2 = computeMilestoneSummary(db, ms.id, '2026-12-29');
    expect(computeMilestoneHealth(ms, sum2, '2026-12-29').level).toBe('risk'); // 未豁免取消导致 risk

    const emptyMs = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'Empty' });
    expect(computeMilestoneSummary(db, emptyMs.id, '2026-12-29').completionRate).toBeNull();
    void ms;
  });

  it('非法流转与达成守卫、冻结快照、达成后集合锁定与重开解锁、移出不删任务、归档保留关联', () => {
    const { db, project, mkTask } = setup();
    mkTask('s1');
    mkTask('s2', { statusCategory: 'done' });
    mkTask('s3', { statusCategory: 'canceled' });

    let ms = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'Release Gate' });
    expect(() => updateMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, lifecycle: 'achieved' })).toThrow(/invalid_milestone_transition/);

    ms = addTasksToMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, taskIds: ['s1', 's2', 's3'] }).record;
    expect(ms.lifecycle).toBe('active');
    expect(() => updateMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, lifecycle: 'achieved' })).toThrow(/milestone_required_tasks_unfinished/);

    db.prepare("UPDATE task SET status_category = 'done' WHERE id = 's1'").run();
    ms = updateMilestoneTaskLink(db, { milestoneId: ms.id, taskId: 's3', actorId: 'u-demo-1', expectedVersion: getMilestoneRecord(db, ms.id)!.version, exempted: true, exemptReason: '上线范围外豁免' });
    ms = updateMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, lifecycle: 'achieved' });
    expect(ms.lifecycle).toBe('achieved');
    expect(ms.acceptanceSnapshot).toMatchObject({ acceptanceVersion: 1 });
    expect((ms.acceptanceSnapshot as { taskIds: string[] }).taskIds).toHaveLength(3);

    expect(() => removeTaskFromMilestone(db, { milestoneId: ms.id, taskId: 's2', actorId: 'u-demo-1', expectedVersion: ms.version })).toThrow(/milestone_achieved_locked/);
    expect(() => addTasksToMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, taskIds: ['s2'] })).toThrow(/milestone_achieved_locked/);

    const reopened = updateMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, lifecycle: 'active' });
    expect(reopened.lifecycle).toBe('active');
    expect(reopened.acceptanceVersion).toBe(2);
    expect(reopened.acceptanceSnapshot).toBeNull();

    const removed = removeTaskFromMilestone(db, { milestoneId: reopened.id, taskId: 's2', actorId: 'u-demo-1', expectedVersion: reopened.version });
    expect(listMilestoneTasks(db, ms.id).map((t) => t.id)).not.toContain('s2');
    expect((db.prepare('SELECT COUNT(*) AS c FROM task WHERE id = ?').get('s2') as { c: number }).c).toBe(1);

    expect(() => updateMilestone(db, { milestoneId: reopened.id, actorId: 'u-demo-1', expectedVersion: reopened.version, title: 'stale' })).toThrow(/Version conflict/);

    const archived = archiveMilestone(db, { milestoneId: reopened.id, actorId: 'u-demo-1', expectedVersion: removed.version });
    expect(archived.archivedAt).not.toBeNull();
    expect(listVisibleMilestones(db, { workspaceId: 'ws-default', actorId: 'u-demo-1' }).map((m) => m.id)).not.toContain(ms.id);
    expect(listVisibleMilestones(db, { workspaceId: 'ws-default', actorId: 'u-demo-1', includeArchived: true }).map((m) => m.id)).toContain(ms.id);
    expect(listMilestoneTasks(db, ms.id).map((t) => t.id)).toContain('s1');
  });

  it('auto 模式在必需任务完成迁移后自动达成并冻结快照；归档里程碑拒绝成员变更', () => {
    const { db, project, mkTask } = setup();
    mkTask('au1');
    mkTask('au2');

    const ms = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'Auto MS', acceptanceMode: 'auto' });
    const linked = addTasksToMilestone(db, { milestoneId: ms.id, actorId: 'u-demo-1', expectedVersion: ms.version, taskIds: ['au1', 'au2'] }).record;
    expect(linked.lifecycle).toBe('active'); // 首次加任务从 not_started 自动推进 active

    transitionTaskInTransaction(db, { taskId: 'au1', toStatusId: 'done', expectedVersion: 1, actorId: 'u-demo-1', actorPermissions: new Set(), scheme: TEST_SCHEME });
    expect(getMilestoneRecord(db, ms.id)!.lifecycle).toBe('active'); // au2 未完成

    transitionTaskInTransaction(db, { taskId: 'au2', toStatusId: 'done', expectedVersion: 1, actorId: 'u-demo-1', actorPermissions: new Set(), scheme: TEST_SCHEME });
    const autoDone = getMilestoneRecord(db, ms.id)!;
    expect(autoDone.lifecycle).toBe('achieved');
    expect(autoDone.acceptanceSnapshot).not.toBeNull();

    const plain = createMilestone(db, { workspaceId: 'ws-default', projectId: project.id, actorId: 'u-demo-1', title: 'Plain' });
    const archivedPlain = archiveMilestone(db, { milestoneId: plain.id, actorId: 'u-demo-1', expectedVersion: 1 });
    expect(() =>
      addTasksToMilestone(db, { milestoneId: plain.id, actorId: 'u-demo-1', expectedVersion: archivedPlain.version, taskIds: ['au1'] }),
    ).toThrow(/milestone_archived/);
  });
});
