import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { ValidationError } from '../src/modules/store/errors';
import { createProjectRecord } from '../src/modules/store/organization-store';
import { createAgentProfile, updateAgentProfile } from '../src/modules/store/agent-profile-store';
import { claimNextRun, createRun } from '../src/modules/store/run-store';

const openDbs: TaskDatabase[] = [];
let db: TaskDatabase;
const T0 = '2026-12-29T12:00:00.000Z';
const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();

beforeEach(() => {
  db = openTaskDatabase(':memory:');
  openDbs.push(db);
});

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

describe('claimNextRun 原子 FIFO 领取与上下文', () => {
  it('FIFO 顺序领取同 Bot 排队 Run，构造 goal/inputs/acceptanceCriteria 且 allowedActions 按 token scopes 派生', () => {
    seedTaskRow(db, {
      id: 'q-1', title: '生成发布验收报告', statusId: 'todo', statusCategory: 'todo',
      ownerId: 'u-demo-1', assigneeId: 'u-demo-1',
      data: { inputs: ['artifact_input_01', { ref: 'doc-1', label: '需求稿' }], acceptanceCriteria: ['覆盖所有阻塞缺陷', '附测试证据'] },
    });
    db.prepare("UPDATE task SET description = '核对构建、接口与回归测试结果' WHERE id = 'q-1'").run();
    seedTaskRow(db, { id: 'q-2', title: '第二个任务', statusId: 'todo', statusCategory: 'todo', ownerId: 'u-demo-1', assigneeId: 'u-demo-1' });
    seedTaskRow(db, { id: 'q-3', title: '别的 Bot 的任务', statusId: 'todo', statusCategory: 'todo', ownerId: 'u-demo-1', assigneeId: 'u-demo-1' });

    const pa = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '领活 Bot A', projectIds: ['proj-default'] });
    const pb = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '领活 Bot B', projectIds: ['proj-default'] });

    createRun(db, { taskId: 'q-1', actorId: 'u-1', profileId: pa.id, nowIso: T0 });
    createRun(db, { taskId: 'q-2', actorId: 'u-1', profileId: pa.id, nowIso: at(1) });
    createRun(db, { taskId: 'q-3', actorId: 'u-1', profileId: pb.id, nowIso: at(0.5) });

    const res = claimNextRun(db, {
      workspaceId: 'ws-default', actorId: pa.principalId, botPrincipalId: pa.principalId,
      scopes: ['run.claim', 'run.report'], leaseTtlSeconds: 120, nowIso: at(5),
    });
    expect(res.claimed).toBe(true);
    if (!res.claimed) return;
    const ctr = res.taskClaimResult;
    expect(ctr.taskId).toBe('q-1'); // FIFO 第一个
    expect(ctr.attempt).toBe(1);
    expect(ctr.leaseToken).toBeTruthy();
    expect(ctr.leaseExpiresAt).toBe(at(125)); // 5 + 120
    expect(ctr.run.status).toBe('running');
    expect(ctr.run).not.toHaveProperty('leaseToken');
    expect(ctr.task.title).toBe('生成发布验收报告');
    expect(ctr.task.goal).toBe('核对构建、接口与回归测试结果');
    expect(ctr.task.inputs).toEqual([{ ref: 'artifact_input_01' }, { ref: 'doc-1', label: '需求稿' }]);
    expect(ctr.task.acceptanceCriteria).toEqual(['覆盖所有阻塞缺陷', '附测试证据']);
    expect(ctr.task.allowedActions).toEqual(['run.report', 'artifact.submit', 'feedback.request']); // 无 heartbeat/events scope

    // 再拉一次领走 q-2（goal 回退 title、acceptanceCriteria 空、只有 claim scope 时 allowedActions 为空数组）
    const res2 = claimNextRun(db, {
      workspaceId: 'ws-default', actorId: pa.principalId, botPrincipalId: pa.principalId,
      scopes: ['run.claim'], nowIso: at(6),
    });
    expect(res2.claimed).toBe(true);
    if (res2.claimed) {
      expect(res2.taskClaimResult.taskId).toBe('q-2');
      expect(res2.taskClaimResult.task.goal).toBe('第二个任务');
      expect(res2.taskClaimResult.task.acceptanceCriteria).toEqual([]);
      expect(res2.taskClaimResult.task.allowedActions).toEqual([]);
    }

    // Bot A 队列已空：不会领走 Bot B 的 q-3
    const res3 = claimNextRun(db, { workspaceId: 'ws-default', actorId: pa.principalId, botPrincipalId: pa.principalId });
    expect(res3.claimed).toBe(false);
    expect(db.prepare("SELECT status FROM run WHERE task_id = 'q-3'").get()).toEqual({ status: 'queued' });
  });

  it('支持 projectId 限定、停用 profile 不派发、Bot 失去项目读取权后跳过旧排队任务', () => {
    const p2 = createProjectRecord(db, { workspaceId: 'ws-default', name: '项目二', ownerId: 'u-1', visibility: 'private', actorId: 'u-1' });
    seedTaskRow(db, { id: 'pa-1', title: '项目一任务', statusId: 'todo', statusCategory: 'todo' });
    seedTaskRow(db, { id: 'pb-1', title: '项目二任务', statusId: 'todo', statusCategory: 'todo', projectId: p2.id, ownerId: 'u-1', assigneeId: 'u-1' });

    const pa = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '多项目 Bot', projectIds: ['proj-default', p2.id] });
    createRun(db, { taskId: 'pa-1', actorId: 'u-1', profileId: pa.id });
    createRun(db, { taskId: 'pb-1', actorId: 'u-1', profileId: pa.id });

    // 限定项目二领取
    const onlyP2 = claimNextRun(db, { workspaceId: 'ws-default', actorId: pa.principalId, botPrincipalId: pa.principalId, projectId: p2.id });
    expect(onlyP2.claimed).toBe(true);
    if (onlyP2.claimed) expect(onlyP2.taskClaimResult.taskId).toBe('pb-1');

    // 移除 Bot 对项目一的成员资格后，旧排队任务不可再被它领取（proj-default 是私有的）
    db.prepare("DELETE FROM project_member WHERE project_id = 'proj-default' AND principal_id = ?").run(pa.principalId);
    const skipped = claimNextRun(db, { workspaceId: 'ws-default', actorId: pa.principalId, botPrincipalId: pa.principalId });
    expect(skipped.claimed).toBe(false);

    // 人类代领模式：profile 校验必填，正常代领 + 停用后不派发
    const p3 = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '代领 Bot', projectIds: ['proj-default'] });
    expect(() => claimNextRun(db, { workspaceId: 'ws-default', actorId: 'u-1' })).toThrow(ValidationError);
    seedTaskRow(db, { id: 'hum-1', title: '人类代领任务', statusId: 'todo', statusCategory: 'todo' });
    createRun(db, { taskId: 'hum-1', actorId: 'u-1', profileId: p3.id });
    const humanClaim = claimNextRun(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p3.id });
    expect(humanClaim.claimed).toBe(true);
    if (humanClaim.claimed) expect(humanClaim.taskClaimResult.task.allowedActions).toContain('artifact.submit');

    seedTaskRow(db, { id: 'hum-2', title: '停用后排队任务', statusId: 'todo', statusCategory: 'todo' });
    createRun(db, { taskId: 'hum-2', actorId: 'u-1', profileId: p3.id });
    updateAgentProfile(db, { workspaceId: 'ws-default', profileId: p3.id, actorId: 'u-1', expectedVersion: 1, enabled: false });
    expect(claimNextRun(db, { workspaceId: 'ws-default', actorId: 'u-1', profileId: p3.id }).claimed).toBe(false);
  });
});
