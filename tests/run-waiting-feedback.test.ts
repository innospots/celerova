import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import {
  appendRunEvents,
  claimRun,
  controlRun,
  createRun,
  heartbeatRun,
  reportRunStatus,
  resumeWaitingInputRunForFeedback,
} from '../src/modules/store/run-store';
import { createCollaborationHandlers } from '../src/modules/server/collaboration-handlers';

const openDbs: TaskDatabase[] = [];
let db: TaskDatabase;
const T0 = '2026-12-29T09:00:00.000Z';
const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();

beforeEach(() => {
  db = openTaskDatabase(':memory:');
  openDbs.push(db);
  seedTaskRow(db, { id: 't-1', title: '生成发布方案', statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
});

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function startRun() {
  const profile = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '方案 Bot', projectIds: ['proj-default'] });
  const run = createRun(db, { taskId: 't-1', actorId: 'u-1', profileId: profile.id as string, nowIso: T0 });
  const claimed = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: at(1) });
  return { profile, run, leaseToken: claimed.leaseToken };
}

describe('Bot 等待输入/等待审批联动', () => {
  it('waiting_input 写摘要评论并发 feedback 待反馈通知，重复同态汇报聚合通知且不刷屏评论', () => {
    const { run, leaseToken } = startRun();
    const r1 = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'waiting_input', message: '需要确认目标环境', nowIso: at(5) });
    expect(r1.run.status).toBe('waiting_input');

    const r2 = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'waiting_input', message: '再次提醒确认环境', nowIso: at(8) });
    expect(r2.outcome).toBe('ok');

    const comments = db.prepare("SELECT * FROM comment WHERE task_id = 't-1'").all() as Array<{ body: string; kind: string; created_by: string }>;
    expect(comments).toHaveLength(1);
    expect(comments[0]!.kind).toBe('bot');
    expect(comments[0]!.body).toContain('[Bot 等待反馈]');
    expect(comments[0]!.body).toContain('需要确认目标环境');
    expect(comments[0]!.body).toContain('回复');
    expect(comments[0]!.created_by).toBe(run.botPrincipalId);

    const notifs = db.prepare("SELECT * FROM notification WHERE kind = 'feedback' AND dedupe_key LIKE 'run-waiting-input:%'").all() as Array<{ aggregate_count: number; recipient_id: string }>;
    // 触发者 u-1 与负责人 u-demo-1 各收到 1 条并各自聚合
    expect(notifs).toHaveLength(2);
    expect(notifs.every((n) => n.aggregate_count >= 2)).toBe(true);
    expect(notifs.map((n) => n.recipient_id).sort()).toEqual(['u-1', 'u-demo-1']);

    // 日志事件与心跳不写评论
    appendRunEvents(db, { runId: run.id, actorId: 'u-1', leaseToken, nowIso: at(9), events: [{ type: 'log', message: '详细日志' }] });
    heartbeatRun(db, { runId: run.id, actorId: 'u-1', leaseToken, nowIso: at(9.5) });
    expect((db.prepare("SELECT COUNT(*) AS c FROM comment WHERE task_id = 't-1'").get() as { c: number }).c).toBe(1);
  });

  it('waiting_approval 发 review 待审核通知与摘要；running/failed 状态变化各写一条对应摘要，paused 不写', () => {
    const { run, leaseToken } = startRun();
    reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'waiting_approval', message: '上线方案待批', nowIso: at(5) });
    expect((db.prepare("SELECT COUNT(*) AS c FROM notification WHERE kind = 'review' AND dedupe_key LIKE 'run-waiting-approval:%'").get() as { c: number }).c).toBe(2);

    reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'running', message: '已获批继续执行', nowIso: at(10) });
    controlRun(db, { runId: run.id, actorId: 'u-1', action: 'pause', expectedVersion: (db.prepare('SELECT version FROM run WHERE id = ?').get(run.id) as { version: number }).version, nowIso: at(11) });
    reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'failed', message: '审批后执行异常', nowIso: at(12) });

    const bodies = (db.prepare("SELECT body FROM comment WHERE task_id = 't-1' ORDER BY rowid ASC").all() as Array<{ body: string }>).map((r) => r.body);
    expect(bodies.some((b) => b.includes('[Bot 等待审批]') && b.includes('上线方案待批'))).toBe(true);
    expect(bodies.some((b) => b.includes('[Bot 正在执行]'))).toBe(true);
    expect(bodies.some((b) => b.includes('[Bot 执行失败]') && b.includes('审批后执行异常'))).toBe(true);
    expect(bodies.some((b) => b.includes('暂停'))).toBe(false);
    expect(bodies).toHaveLength(3);
  });

  it('resume 命令支持从 waiting_input 与 waiting_approval 恢复并保留续期原租约', () => {
    const { run, leaseToken } = startRun();
    reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'waiting_input', message: '等输入', nowIso: at(5) });
    const w1 = db.prepare('SELECT version FROM run WHERE id = ?').get(run.id) as { version: number };
    const res1 = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'resume', expectedVersion: w1.version, nowIso: at(10) });
    expect(res1.applied).toBe(true);
    expect(res1.run.status).toBe('running');
    expect(res1.run.leaseExpiresAt).toBe(at(70)); // now + 60s
    // 原 token 继续有效可心跳
    const hb = heartbeatRun(db, { runId: run.id, actorId: 'u-1', leaseToken, nowIso: at(12) });
    expect(hb.outcome).toBe('ok');

    reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'waiting_approval', nowIso: at(15) });
    const v2 = db.prepare('SELECT version FROM run WHERE id = ?').get(run.id) as { version: number };
    const res2 = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'resume', expectedVersion: v2.version, nowIso: at(20) });
    expect(res2.run.status).toBe('running');
  });

  it('人类发表评论自动唤醒 waiting_input Run 并返回 wokenRunId；Bot 身份评论不触发唤醒', () => {
    const { run, leaseToken } = startRun();
    reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'waiting_input', message: '请提供环境信息', nowIso: at(5) });
    const beforeVersion = (db.prepare('SELECT version FROM run WHERE id = ?').get(run.id) as { version: number }).version;

    // Bot principal 评论不唤醒
    const botWake = resumeWaitingInputRunForFeedback(db, { taskId: 't-1', actorId: run.botPrincipalId, commentId: 'fake-bot-comment', nowIso: at(8) });
    expect(botWake.woken).toBe(false);
    expect((db.prepare('SELECT status FROM run WHERE id = ?').get(run.id) as { status: string }).status).toBe('waiting_input');

    // 人类通过评论 handler 回复触发唤醒
    const handlers = createCollaborationHandlers({ db, actor: { actorId: 'u-1' } });
    const res = handlers.handleCreateComment('t-1', { body: '目标环境已确认为预发环境，请继续' });
    expect(res.status).toBe(201);
    const body = res.body as { wokenRunId?: string | null };
    expect(body.wokenRunId).toBe(run.id);

    const after = db.prepare('SELECT status, lease_token, lease_expires_at, version FROM run WHERE id = ?').get(run.id) as { status: string; lease_token: string | null; lease_expires_at: string; version: number };
    expect(after.status).toBe('running');
    expect(after.lease_token).toBeTruthy(); // 租约凭据保留
    expect(after.version).toBe(beforeVersion + 1);

    // 已唤醒后再次评论不重复 bump version
    const vAfter = after.version;
    const second = handlers.handleCreateComment('t-1', { body: '补充一点背景说明' });
    expect((second.body as { wokenRunId?: string | null }).wokenRunId ?? null).toBeNull();
    expect((db.prepare('SELECT version FROM run WHERE id = ?').get(run.id) as { version: number }).version).toBe(vAfter);
  });
});
