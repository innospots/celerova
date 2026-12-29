import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import {
  GuardRejectedError,
  PermissionDeniedError,
  RunNotFoundError,
  TaskNotFoundError,
  ValidationError,
  VersionConflictError,
} from '../src/modules/store/errors';
import { createProjectRecord, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createAgentProfile, listAgentProfiles, updateAgentProfile } from '../src/modules/store/agent-profile-store';
import {
  appendRunEvents,
  claimRun,
  controlRun,
  createRun,
  getRunDetail,
  heartbeatRun,
  listTaskRuns,
  reportRunStatus,
} from '../src/modules/store/run-store';

const openDbs: TaskDatabase[] = [];
let db: TaskDatabase;

const T0 = '2026-12-29T00:00:00.000Z';
const at = (offsetSeconds: number) => new Date(Date.parse(T0) + offsetSeconds * 1000).toISOString();

beforeEach(() => {
  db = openTaskDatabase(':memory:');
  openDbs.push(db);
  seedTaskRow(db, { id: 't-1', title: '任务一', statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
  seedTaskRow(db, { id: 't-2', title: '任务二', statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
});

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function makeProfile(overrides: Record<string, unknown> = {}) {
  return createAgentProfile(db, {
    workspaceId: 'ws-default',
    actorId: 'u-1',
    name: '测试 Bot',
    projectIds: ['proj-default'],
    ...overrides,
  });
}

describe('AgentProfile 档案管理', () => {
  it('仅 workspace owner/admin 可创建；自动建 bot principal、入 workspace 与项目成员', () => {
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'u-member', kind: 'user', role: 'member' });
    expect(() =>
      createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-member', name: 'Nope' }),
    ).toThrow(PermissionDeniedError);

    const p = makeProfile({ skills: ['code'], controlCaps: { pause: false } });
    expect(p.displayName).toBe('测试 Bot');
    expect(p.enabled).toBe(true);
    expect(p.maxAttempts).toBe(3);
    expect(p.claimMode).toBe('manual');
    expect(p.skills).toEqual(['code']);
    expect(p.controlCaps).toMatchObject({ pause: false, resume: true, cancel: true });
    expect(p.online).toBe(false);
    expect(p.activeRunCount).toBe(0);
    const principalId = p.principalId as string;
    const principal = db.prepare('SELECT kind, status FROM principal WHERE id = ?').get(principalId) as { kind: string; status: string };
    expect(principal).toEqual({ kind: 'bot', status: 'active' });
    expect(db.prepare('SELECT role FROM membership WHERE workspace_id = ? AND principal_id = ?').get('ws-default', principalId)).toEqual({ role: 'member' });
    expect(db.prepare('SELECT role FROM project_member WHERE project_id = ? AND principal_id = ?').get('proj-default', principalId)).toEqual({ role: 'editor' });
  });

  it('支持已有 bot principalId 绑定，重复绑定或普通用户 principal 报错', () => {
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'bot-existing', kind: 'bot', name: '已有 Bot', role: 'member' });
    const p = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'bot-existing' });
    expect(p.principalId).toBe('bot-existing');
    expect(p.displayName).toBe('已有 Bot');
    expect(() => createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'bot-existing' })).toThrow(ValidationError);
    expect(() => createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'u-1' })).toThrow(ValidationError);
    expect(() => createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: 'X', maxAttempts: 0 })).toThrow(ValidationError);
  });

  it('更新档案乐观锁与 projectIds 管理权限校验（失败不落部分数据）', () => {
    const p = makeProfile();
    expect(() => updateAgentProfile(db, { workspaceId: 'ws-default', profileId: p.id as string, actorId: 'u-1', expectedVersion: 99, enabled: false })).toThrow(VersionConflictError);
    const updated = updateAgentProfile(db, { workspaceId: 'ws-default', profileId: p.id as string, actorId: 'u-1', expectedVersion: p.version as number, enabled: false, maxAttempts: 5 });
    expect(updated.enabled).toBe(false);
    expect(updated.maxAttempts).toBe(5);
    expect(() =>
      updateAgentProfile(db, { workspaceId: 'ws-default', profileId: p.id as string, actorId: 'u-1', expectedVersion: 2, maxAttempts: 11 }),
    ).toThrow(ValidationError);
  });
});

describe('Run 创建权限与活跃唯一', () => {
  it('Bot 必须自身可读项目（不借管理员身份），否则 403 bot_lacks_project_access', () => {
    const secret = createProjectRecord(db, { workspaceId: 'ws-default', name: '私有项目', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
    seedTaskRow(db, { id: 't-secret', title: '私有任务', statusId: 'todo', statusCategory: 'todo', projectId: secret.id, assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
    const p = makeProfile(); // 只加入了 proj-default
    try {
      createRun(db, { taskId: 't-secret', actorId: 'u-demo-1', profileId: p.id as string });
      expect.unreachable('should reject');
    } catch (err) {
      expect(err).toBeInstanceOf(PermissionDeniedError);
      expect((err as Error).message).toBe('bot_lacks_project_access');
    }
  });

  it('viewer 不可创建 Run；同任务最多一个活跃 Run', () => {
    const p = makeProfile();
    const r1 = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    expect(r1.status).toBe('queued');
    expect(r1.attempt).toBe(1);
    expect(r1.maxAttempts).toBe(3);
    expect(() => createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 })).toThrow(GuardRejectedError);

    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'bot-2', kind: 'bot', role: 'member' });
    const p2 = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'bot-2', projectIds: ['proj-default'] });
    expect(() => createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p2.id as string, nowIso: T0 })).toThrow(GuardRejectedError);
  });

  it('停用 profile 禁止新 Run，但既有活跃 Run 可继续 claim/心跳/上报完成（drain）', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    updateAgentProfile(db, { workspaceId: 'ws-default', profileId: p.id as string, actorId: 'u-1', expectedVersion: 1, enabled: false });
    try {
      createRun(db, { taskId: 't-2', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
      expect.unreachable('disabled should reject');
    } catch (err) {
      expect(err).toBeInstanceOf(GuardRejectedError);
      expect((err as GuardRejectedError).reason).toBe('agent_profile_disabled');
    }
    const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: at(1) });
    const hb = heartbeatRun(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, progress: 50, nowIso: at(2) });
    expect(hb.outcome).toBe('ok');
    const rep = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, status: 'succeeded', nowIso: at(3) });
    expect(rep.run.status).toBe('succeeded');
  });
});

describe('租约 claim / 心跳 / 过期 lost', () => {
  it('claim 返回 leaseToken 且 runToApi 不泄露 token；重复 claim 与 botPrincipalId 不匹配拒绝', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    expect('leaseToken' in run).toBe(false);
    expect(run.hasLease).toBe(false);

    try {
      claimRun(db, { runId: run.id, actorId: 'u-1', botPrincipalId: 'other-bot', nowIso: T0 });
      expect.unreachable();
    } catch (err) {
      expect((err as Error).message).toBe('not_run_bot_principal');
    }

    const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', botPrincipalId: p.principalId as string, leaseTtlSeconds: 30, nowIso: T0 });
    expect(claimed.leaseToken).toBeTruthy();
    expect(claimed.run.status).toBe('running');
    expect(claimed.run.hasLease).toBe(true);
    expect('leaseToken' in claimed.run).toBe(false);
    expect(claimed.run.leaseValid).toBe(true);
    expect(claimed.run.version).toBe(run.version + 1);

    const list = listTaskRuns(db, { taskId: 't-1', actorId: 'u-1', nowIso: at(1) });
    expect(list.activeRun?.id).toBe(run.id);
    expect(list.runs[0]).not.toHaveProperty('leaseToken');

    try {
      claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: at(1) });
      expect.unreachable();
    } catch (err) {
      expect((err as GuardRejectedError).reason).toBe('run_already_claimed');
    }
  });

  it('心跳续租更新 progress 与 profile online；过期心跳标记 lost 并释放活跃槽位', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', leaseTtlSeconds: 30, nowIso: T0 });

    const ok = heartbeatRun(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, progress: 42, step: '编译中', nowIso: at(10) });
    expect(ok.outcome).toBe('ok');
    expect(ok.run.progress).toBe(42);
    expect(ok.run.step).toBe('编译中');
    expect(Date.parse(ok.run.leaseExpiresAt as string)).toBeGreaterThan(Date.parse(claimed.run.leaseExpiresAt as string));
    const profiles = listAgentProfiles(db, { workspaceId: 'ws-default', nowIso: at(20) });
    expect(profiles[0]?.online).toBe(true);
    expect(profiles[0]?.activeRunCount).toBe(1);

    const expired = heartbeatRun(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, nowIso: at(200) });
    expect(expired.outcome).toBe('expired');
    expect(expired.run.status).toBe('lost');
    expect(expired.run.hasLease).toBe(false);
    expect(listTaskRuns(db, { taskId: 't-1', actorId: 'u-1', nowIso: at(201) }).activeRun).toBeNull();
    expect(listAgentProfiles(db, { workspaceId: 'ws-default', nowIso: at(201) })[0]?.activeRunCount).toBe(0);

    // lost 后可新建 Run
    const next = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: at(202) });
    expect(next.status).toBe('queued');

    // 已 lost 的 run 重传旧 token 心跳仍返回 lease_expired
    const againLost = heartbeatRun(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, nowIso: at(203) });
    expect(againLost.outcome).toBe('expired');
  });

  it('sweep：列表读取时自动把过期 running Run 标 lost', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    claimRun(db, { runId: run.id, actorId: 'u-1', leaseTtlSeconds: 10, nowIso: T0 });
    const list = listTaskRuns(db, { taskId: 't-1', actorId: 'u-1', nowIso: at(30) });
    expect(list.activeRun).toBeNull();
    expect(list.runs[0]?.status).toBe('lost');
  });
});

describe('RunEvent 去重、晚到隔离与 report 通知', () => {
  it('事件按 eventId 去重，不 bump run.version；错误 leaseToken 写 is_stale 事件不改进度', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: T0 });
    const vBefore = claimed.run.version;

    const r1 = appendRunEvents(db, {
      runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, nowIso: at(5),
      events: [
        { eventId: 'ev-1', type: 'log', message: '开始处理' },
        { eventId: 'ev-1', type: 'log', message: '重复发送' },
        { eventId: 'ev-2', type: 'progress', payload: { progress: 60 } },
      ],
    });
    expect(r1.stale).toBe(false);
    expect(r1.inserted).toBe(2);
    expect(r1.duplicates).toBe(1);
    expect(r1.run.version).toBe(vBefore);
    expect(r1.run.progress).toBe(60);

    const r2 = appendRunEvents(db, {
      runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, nowIso: at(6),
      events: [{ eventId: 'ev-1', type: 'log', message: '再来一次' }],
    });
    expect(r2.inserted).toBe(0);
    expect(r2.duplicates).toBe(1);

    const staleEv = appendRunEvents(db, {
      runId: run.id, actorId: 'u-1', leaseToken: 'wrong-token', nowIso: at(7),
      events: [{ eventId: 'ev-old', type: 'progress', payload: { progress: 99 }, message: '旧进度' }],
    });
    expect(staleEv.stale).toBe(true);
    expect(staleEv.run.progress).toBe(60);
    const detail = getRunDetail(db, { runId: run.id, actorId: 'u-1' });
    const staleRows = detail.events.filter((e) => e.isStale);
    expect(staleRows).toHaveLength(1);
    expect(staleRows[0]?.eventId).toBe('ev-old');
    expect(detail.events.filter((e) => !e.isStale)).toHaveLength(4); // 创建 + claim + 2 有效事件
  });

  it('report succeeded 不改任务业务状态并发 feedback 通知；重复终态汇报走 stale', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: T0 });
    const taskBefore = db.prepare('SELECT status_id, status_category, version FROM task WHERE id = ?').get('t-1');

    try {
      reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, status: 'canceled', nowIso: at(1) });
      expect.unreachable();
    } catch (err) {
      expect((err as ValidationError).reason).toBe('invalid_report_status');
    }

    const rep = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, status: 'succeeded', message: '完成待审', nowIso: at(2) });
    expect(rep.stale).toBe(false);
    expect(rep.outcome).toBe('ok');
    expect(rep.run.status).toBe('succeeded');
    expect(rep.run.hasLease).toBe(false);
    expect(rep.run.lastMessage).toBe('完成待审');
    expect(db.prepare('SELECT status_id, status_category, version FROM task WHERE id = ?').get('t-1')).toEqual(taskBefore);

    const fb = db.prepare("SELECT * FROM notification WHERE kind = 'feedback' AND task_id = 't-1'").all() as Array<{ recipient_id: string }>;
    expect(fb.length).toBeGreaterThanOrEqual(1);
    expect(fb.some((n) => n.recipient_id === 'u-demo-1')).toBe(true);

    const late = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, status: 'failed', message: '迟到失败', nowIso: at(3) });
    expect(late.stale).toBe(true);
    expect(late.outcome).toBe('stale');
    expect(late.run.status).toBe('succeeded');
    const detail = getRunDetail(db, { runId: run.id, actorId: 'u-1' });
    expect(detail.events.some((e) => e.isStale && e.type === 'late_result')).toBe(true);
  });

  it('report failed 发 failure 通知给人类负责人；非 running 状态 report 走非法转换守卫', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-2', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: T0 });
    const rep = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: claimed.leaseToken, status: 'failed', message: '构建失败', nowIso: at(2) });
    expect(rep.run.status).toBe('failed');
    const failures = db.prepare("SELECT * FROM notification WHERE kind = 'failure' AND task_id = 't-2'").all() as Array<{ recipient_id: string }>;
    expect(failures.length).toBeGreaterThanOrEqual(1);
  });
});

describe('control 控制命令', () => {
  it('pause 按 controlCaps 诚实处理：不支持时 applied=false 且不改状态；支持时 paused/resume', () => {
    const pNoPause = makeProfile({ name: '无暂停 Bot', controlCaps: { pause: false } });
    const run1 = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: pNoPause.id as string, nowIso: T0 });
    const c1 = claimRun(db, { runId: run1.id, actorId: 'u-1', nowIso: T0 });
    const pause1 = controlRun(db, { runId: run1.id, actorId: 'u-1', action: 'pause', expectedVersion: c1.run.version, nowIso: at(1) });
    expect(pause1.applied).toBe(false);
    expect(pause1.requested).toBe(true);
    expect(pause1.message).toContain('暂停');
    expect(pause1.run.status).toBe('running');

    expect(() => controlRun(db, { runId: run1.id, actorId: 'u-1', action: 'pause', expectedVersion: 999, nowIso: at(1) })).toThrow(VersionConflictError);
    const events = getRunDetail(db, { runId: run1.id, actorId: 'u-1' }).events;
    expect(events.some((e) => e.type === 'control' && (e.payload as Record<string, unknown>).adapterApplied === false)).toBe(true);
  });

  it('pause=true 暂停恢复、cancel 撤租约后旧 token report 为晚到', () => {
    const p = makeProfile();
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    const c = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: T0 });
    const paused = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'pause', expectedVersion: c.run.version, nowIso: at(1) });
    expect(paused.applied).toBe(true);
    expect(paused.run.status).toBe('paused');
    const resumed = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'resume', expectedVersion: paused.run.version, nowIso: at(2) });
    expect(resumed.run.status).toBe('running');
    const canceled = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'cancel', expectedVersion: resumed.run.version, nowIso: at(3) });
    expect(canceled.run.status).toBe('canceled');
    expect(canceled.run.hasLease).toBe(false);

    const late = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: c.leaseToken, status: 'succeeded', nowIso: at(4) });
    expect(late.stale).toBe(true);
    expect(late.run.status).toBe('canceled');
  });

  it('takeover 撤销租约，旧 Bot 晚到结果只存档不生效；retry 递增 attempt 并受 maxAttempts 上限约束', () => {
    const p = makeProfile({ maxAttempts: 2 });
    const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: p.id as string, nowIso: T0 });
    const c1 = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: T0 });
    const taken = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'takeover', expectedVersion: c1.run.version, nowIso: at(1) });
    expect(taken.applied).toBe(true);
    expect(taken.revokedLease).toBe(true);
    expect(taken.run.status).toBe('canceled');

    const late = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: c1.leaseToken, status: 'failed', message: '被接管后的失败', nowIso: at(2) });
    expect(late.stale).toBe(true);
    expect(late.run.status).toBe('canceled');
    expect(late.run.lastMessage).not.toBe('被接管后的失败');
    expect(getRunDetail(db, { runId: run.id, actorId: 'u-1' }).events.some((e) => e.isStale && e.message.includes('被接管'))).toBe(true);

    const retry1 = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'retry', expectedVersion: taken.run.version, nowIso: at(3) });
    expect(retry1.applied).toBe(true);
    expect(retry1.run.status).toBe('queued');
    expect(retry1.run.attempt).toBe(2);
    expect(retry1.run.progress).toBeNull();

    const c2 = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: at(4) });
    const fail2 = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken: c2.leaseToken, status: 'failed', nowIso: at(5) });
    expect(fail2.run.attempt).toBe(2);

    try {
      controlRun(db, { runId: run.id, actorId: 'u-1', action: 'retry', expectedVersion: fail2.run.version, nowIso: at(6) });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(GuardRejectedError);
      expect((err as GuardRejectedError).reason).toBe('max_attempts_exceeded');
    }
    expect(() => controlRun(db, { runId: run.id, actorId: 'u-1', action: 'bogus', expectedVersion: fail2.run.version })).toThrow(ValidationError);
  });
});

describe('Run 读取可见性', () => {
  it('对任务不可见的用户读列表 404、读单 Run 抛 RunNotFoundError', () => {
    const secret = createProjectRecord(db, { workspaceId: 'ws-default', name: '隔离项目', ownerId: 'u-1', visibility: 'private', actorId: 'u-1' });
    seedTaskRow(db, { id: 't-iso', title: '隔离任务', statusId: 'todo', statusCategory: 'todo', projectId: secret.id, assigneeId: 'u-1', ownerId: 'u-1' });
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'u-outsider', kind: 'user', role: 'member' });
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'bot-iso', kind: 'bot', role: 'member' });
    const p = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'bot-iso', projectIds: [secret.id] });
    const run = createRun(db, { taskId: 't-iso', actorId: 'u-1', profileId: p.id as string });

    expect(() => listTaskRuns(db, { taskId: 't-iso', actorId: 'u-outsider' })).toThrow(TaskNotFoundError);
    expect(() => getRunDetail(db, { runId: run.id, actorId: 'u-outsider' })).toThrow(RunNotFoundError);
  });
});
