import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { GuardRejectedError, ValidationError } from '../src/modules/store/errors';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from '../src/modules/server/presets';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import { claimRun, controlRun, createRun, getRunDetail, reportRunStatus } from '../src/modules/store/run-store';
import { createArtifactVersion, decideReview, listArtifactsForTask, listReviewsWithArtifacts } from '../src/modules/store/review-store';

const openDbs: TaskDatabase[] = [];
let db: TaskDatabase;
const schemeForType = (typeId: string) => PRESET_SCHEMES_BY_TYPE[typeId] ?? DEFAULT_SCHEME;
const T0 = '2026-12-29T08:00:00.000Z';
const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();

beforeEach(() => {
  db = openTaskDatabase(':memory:');
  openDbs.push(db);
  seedTaskRow(db, { id: 't-1', title: '写接口联调', statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
  seedTaskRow(db, { id: 't-2', title: '另一个任务', statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
});

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

function makeRunningRun(taskId = 't-1', nowOffset = 0) {
  const p = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: '交付 Bot', projectIds: ['proj-default'] });
  const r = createRun(db, { taskId, actorId: 'u-demo-1', profileId: p.id as string, nowIso: at(nowOffset) });
  const c = claimRun(db, { runId: r.id, actorId: 'u-1', nowIso: at(nowOffset + 1) });
  return { profile: p, run: r, leaseToken: c.leaseToken };
}

describe('Run 交付与审核联动', () => {
  it('report 带 artifact 默认落交付版本并送审：submittedBy 为 Bot、run_id 关联、任务推进到 review', () => {
    const { run, leaseToken } = makeRunningRun();
    const res = reportRunStatus(db, {
      runId: run.id, actorId: 'u-1', leaseToken, status: 'succeeded', message: '联调已完成', nowIso: at(10),
      artifact: { title: '联调报告 v1', summary: '接口自检全部通过', links: ['https://example.com/report'] },
      reviewerId: 'u-1', criteria: '覆盖率达标', schemeForType,
    });

    expect(res.outcome).toBe('ok');
    expect(res.artifact).toBeTruthy();
    expect(res.review?.status).toBe('pending');
    expect(res.artifact!.runId).toBe(run.id);
    expect(res.review!.runId).toBe(run.id);
    expect(res.artifact!.submittedBy).not.toBe('u-1'); // Bot principal
    expect(res.taskRow?.status_category).toBe('review');

    const detail = getRunDetail(db, { runId: run.id, actorId: 'u-1' });
    expect(detail.events.some((e) => e.type === 'artifact' && !e.isStale)).toBe(true);
  });

  it('审核通过推进任务到 done，写 RunEvent 并通知人类触发者；人类审核者不触发自审', () => {
    const { run, leaseToken } = makeRunningRun();
    const rep = reportRunStatus(db, {
      runId: run.id, actorId: 'u-1', leaseToken, status: 'succeeded', nowIso: at(10),
      artifact: { title: '联调报告', summary: '完成' }, reviewerId: 'u-1', schemeForType,
    });

    // 审核人是 u-1（也是 HTTP 汇报 actor），若 submittedBy 是 u-1 会触发 self_review_forbidden
    const dec = decideReview(db, {
      workspaceId: 'ws-default', taskId: 't-1', reviewId: rep.review!.id, actorId: 'u-1',
      decision: 'approved', reviewNote: '质量很好', expectedVersion: rep.review!.version, schemeForType,
    });
    expect(dec.review.status).toBe('approved');
    expect(dec.row.status_category).toBe('done');

    const detail = getRunDetail(db, { runId: run.id, actorId: 'u-1' });
    expect(detail.events.some((e) => e.type === 'review' && e.message.includes('审核通过'))).toBe(true);

    // 任务 owner u-demo-1 或触发者收到审核结果 feedback 通知（给人类的那条）
    const humanNotices = db.prepare(
      "SELECT * FROM notification WHERE kind = 'feedback' AND task_id = 't-1' AND dedupe_key LIKE 'review-result-run:%'",
    ).all() as Array<{ recipient_id: string; title: string }>;
    expect(humanNotices.length).toBeGreaterThanOrEqual(1);
    expect(humanNotices.every((n) => n.recipient_id === 'u-demo-1')).toBe(true);
  });

  it('文档[887]完整闭环：送审 → 退回修改 → succeeded Run 可 retry 重新排队 → 提交 v2 自动撤回旧单 → 审核通过完成', () => {
    const { run, leaseToken } = makeRunningRun();
    const rep1 = reportRunStatus(db, {
      runId: run.id, actorId: 'u-1', leaseToken, status: 'succeeded', nowIso: at(10),
      artifact: { title: '交付版本一', summary: '初版缺少覆盖证据' }, criteria: '需附测试报告', schemeForType,
    });
    expect(rep1.taskRow?.status_category).toBe('review');

    const dec1 = decideReview(db, {
      workspaceId: 'ws-default', taskId: 't-1', reviewId: rep1.review!.id, actorId: 'u-1',
      decision: 'changes_requested', reviewNote: '缺少覆盖证据', expectedVersion: rep1.review!.version, schemeForType,
    });
    expect(dec1.review.status).toBe('changes_requested');
    expect(dec1.row.status_category).toBe('active');

    // 未关联退回审核的 succeeded Run 不可 retry 由其他测试保证；此处应允许
    const retried = controlRun(db, { runId: run.id, actorId: 'u-1', action: 'retry', expectedVersion: rep1.run.version, nowIso: at(20) });
    expect(retried.applied).toBe(true);
    expect(retried.run.status).toBe('queued');
    expect(retried.run.attempt).toBe(2);

    const c2 = claimRun(db, { runId: run.id, actorId: 'u-1', nowIso: at(21) });
    const rep2 = reportRunStatus(db, {
      runId: run.id, actorId: 'u-1', leaseToken: c2.leaseToken, status: 'succeeded', nowIso: at(30),
      artifact: { title: '交付版本二', summary: '已补充测试报告' }, schemeForType,
    });
    expect(rep2.artifact!.artifactVersion).toBe(2);
    expect(rep2.review!.status).toBe('pending');
    expect(rep2.artifact!.runId).toBe(run.id);

    // 最新 Run attempt 事件仍归属 attempt 2
    const evs = getRunDetail(db, { runId: run.id, actorId: 'u-1' }).events;
    expect(evs.some((e) => e.type === 'artifact' && e.attempt === 2)).toBe(true);

    const dec2 = decideReview(db, {
      workspaceId: 'ws-default', taskId: 't-1', reviewId: rep2.review!.id, actorId: 'u-1',
      decision: 'approved', expectedVersion: rep2.review!.version, schemeForType,
    });
    expect(dec2.review.status).toBe('approved');
    expect(dec2.row.status_category).toBe('done');
    expect(listArtifactsForTask(db, { taskId: 't-1', actorId: 'u-1' })).toHaveLength(2);
  });

  it('普通 report 不带 artifact 不改任务状态也不建交付；submitForReview=false 只建草稿不送审', () => {
    const r1 = makeRunningRun('t-1', 0);
    reportRunStatus(db, { runId: r1.run.id, actorId: 'u-1', leaseToken: r1.leaseToken, status: 'succeeded', nowIso: at(5) });
    expect(listArtifactsForTask(db, { taskId: 't-1', actorId: 'u-1' })).toHaveLength(0);
    expect((db.prepare('SELECT status_category FROM task WHERE id = ?').get('t-1') as { status_category: string }).status_category).toBe('todo');

    const r2 = makeRunningRun('t-2', 10);
    const res2 = reportRunStatus(db, {
      runId: r2.run.id, actorId: 'u-1', leaseToken: r2.leaseToken, status: 'succeeded', nowIso: at(20),
      artifact: { title: '草稿交付', summary: '先存草稿' }, submitForReview: false, schemeForType,
    });
    expect(res2.artifact).toBeTruthy();
    expect(res2.review ?? null).toBeNull();
    expect(res2.taskRow?.status_category).toBe('todo');
    expect(listReviewsWithArtifacts(db, { taskId: 't-2', actorId: 'u-1' })).toHaveLength(0);
  });

  it('送审失败（如无效 reviewer）整个 report 事务回滚；跨任务 runId 创建交付拒绝', () => {
    const { run, leaseToken } = makeRunningRun();
    try {
      reportRunStatus(db, {
        runId: run.id, actorId: 'u-1', leaseToken, status: 'succeeded', nowIso: at(10),
        artifact: { title: '带无效审核人的交付' }, reviewerId: 'nonexistent-user', schemeForType,
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
    }
    // Run 仍为 running 且未被误标终态、无残留 artifact
    const runRow = db.prepare('SELECT status FROM run WHERE id = ?').get(run.id) as { status: string };
    expect(runRow.status).toBe('running');
    expect(listArtifactsForTask(db, { taskId: 't-1', actorId: 'u-1' })).toHaveLength(0);

    // 跨任务伪造 runId
    try {
      createArtifactVersion(db, {
        workspaceId: 'ws-default', taskId: 't-2', actorId: 'u-1', runId: run.id, title: '伪造关联', schemeForType,
      });
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      expect((err as ValidationError).reason).toBe('invalid_run_id');
    }

    // 普通未关联交付的 succeeded Run 不可 retry
    const repPlain = reportRunStatus(db, { runId: run.id, actorId: 'u-1', leaseToken, status: 'succeeded', nowIso: at(15) });
    expect(repPlain.run.status).toBe('succeeded');
    expect(() => controlRun(db, { runId: run.id, actorId: 'u-1', action: 'retry', expectedVersion: repPlain.run.version })).toThrow(GuardRejectedError);
  });
});
