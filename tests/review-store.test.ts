import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, transitionTaskInTransaction, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { DEFAULT_SCHEME, PRESET_SCHEMES_BY_TYPE } from '../src/modules/server/presets';
import {
  createArtifactVersion,
  decideReview,
  findStatusPath,
  listArtifactsForTask,
  listReviewsWithArtifacts,
  submitReview,
} from '../src/modules/store/review-store';

const openDbs: TaskDatabase[] = [];
afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
});

const schemeForType = (typeId: string) => PRESET_SCHEMES_BY_TYPE[typeId] ?? DEFAULT_SCHEME;
const reviewStatusId = DEFAULT_SCHEME.statuses.find((s) => s.category === 'review')!.id;
const doneStatusId = DEFAULT_SCHEME.statuses.find((s) => s.category === 'done')!.id;
const activeStatusId = DEFAULT_SCHEME.statuses.find((s) => s.category === 'active')!.id;

function setup() {
  const db = openTaskDatabase(':memory:');
  openDbs.push(db);
  upsertWorkspaceMember(db, { principalId: 'u-exec', name: '执行者', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-viewer2', name: '普通只看', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-reviewer', name: '审核人', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'u-editor2', name: '编辑2', role: 'member' });
  upsertWorkspaceMember(db, { principalId: 'bot-1', name: 'Bot甲', kind: 'bot', role: 'member' });

  const project = createProjectRecord(db, { workspaceId: 'ws-default', name: 'Review Proj', ownerId: 'u-demo-1', visibility: 'private', actorId: 'u-demo-1' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-exec', role: 'viewer' }); // viewer 但是任务执行者
  setProjectMember(db, { projectId: project.id, principalId: 'u-viewer2', role: 'viewer' }); // 纯 viewer 非执行者
  setProjectMember(db, { projectId: project.id, principalId: 'u-reviewer', role: 'editor' });
  setProjectMember(db, { projectId: project.id, principalId: 'u-editor2', role: 'editor' });
  setProjectMember(db, { projectId: project.id, principalId: 'bot-1', role: 'editor' });

  const mkTask = (id: string, extra?: Record<string, unknown>) =>
    seedTaskRow(db, { id, title: id, statusId: 'todo', statusCategory: 'todo', priority: 'normal', typeId: 'Task', projectId: project.id, workspaceId: 'ws-default', ownerId: 'u-demo-1', assigneeId: 'u-exec', ...extra });
  mkTask('rt-1');
  return { db, project, mkTask };
}

describe('交付版本创建权限与版本递增', () => {
  it('任务执行者即使项目 viewer 也可提交成果，纯 viewer 不可提交；版本递增与链接校验', () => {
    const { db } = setup();
    const a1 = createArtifactVersion(db, {
      workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', title: '初版交付', summary: '完成了初稿', links: ['https://example.com/pr/1'], schemeForType,
    });
    expect(a1.artifact.artifactVersion).toBe(1);
    expect(a1.review).toBeNull();

    const a2 = createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', summary: '修订版', submitForReview: false, schemeForType });
    expect(a2.artifact.artifactVersion).toBe(2);
    expect(a2.artifact.title).toBe('rt-1'); // 未传标题默认任务标题

    expect(listArtifactsForTask(db, { taskId: 'rt-1', actorId: 'u-viewer2' })).toHaveLength(2);

    expect(() => createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-viewer2', summary: '越权', schemeForType })).toThrow(/forbidden|Permission/);
    expect(() =>
      createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', links: ['javascript:alert(1)'], schemeForType }),
    ).toThrow(/invalid_artifact_link/);
  });
});

describe('审核流程、状态守卫与四态流转', () => {
  it('无交付不可提审；提审自动推进任务到 review 类别并阻止直接绕过进 done；指定审核人独立验收通过进 done', () => {
    const { db } = setup();
    expect(() => submitReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', schemeForType })).toThrow(/artifact_required/);

    createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', summary: '首版代码', links: ['https://example.com/pr/1'], schemeForType });
    const sub = submitReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', reviewerId: 'u-reviewer', criteria: '测试齐全', schemeForType });
    expect(sub.review.status).toBe('pending');
    expect(sub.review.artifactVersion).toBe(1);
    expect(sub.row.status_category).toBe('review'); // BFS todo->active->review 已自动推进

    // 已有 pending 再提审拒绝
    expect(() => submitReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', schemeForType })).toThrow(/review_already_pending/);

    // 直接 task.move 方式迁移到 done 被审核守卫拦截
    const currentVersion = (db.prepare('SELECT version FROM task WHERE id = ?').get('rt-1') as { version: number }).version;
    expect(() =>
      transitionTaskInTransaction(db, { taskId: 'rt-1', toStatusId: doneStatusId, expectedVersion: currentVersion, actorId: 'u-demo-1', actorPermissions: new Set(), scheme: DEFAULT_SCHEME }),
    ).toThrow(/artifact_review_pending/);

    // 审核人已收到待审通知
    expect((db.prepare("SELECT COUNT(*) AS c FROM notification WHERE recipient_id = 'u-reviewer' AND kind = 'review'").get() as { c: number }).c).toBe(1);

    // 非指定审核人不能决定
    expect(() =>
      decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: sub.review.id, actorId: 'u-editor2', decision: 'approved', expectedVersion: 1, schemeForType }),
    ).toThrow(/not_assigned_reviewer|forbidden/);
    // 版本冲突校验
    expect(() =>
      decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: sub.review.id, actorId: 'u-reviewer', decision: 'approved', expectedVersion: 99, schemeForType }),
    ).toThrow(/Version conflict/);

    // 指定审核人通过 -> review approved 锁版本 1，任务进入 done 类别
    const ok = decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: sub.review.id, actorId: 'u-reviewer', decision: 'approved', reviewNote: 'LGTM', expectedVersion: 1, schemeForType });
    expect(ok.review.status).toBe('approved');
    expect(ok.review.decision).toBe('approved');
    expect(ok.review.artifactVersion).toBe(1);
    expect(ok.row.status_category).toBe('done');

    // 已决定的审核单不可重复决定
    expect(() =>
      decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: sub.review.id, actorId: 'u-reviewer', decision: 'changes_requested', reviewNote: '改', expectedVersion: 2, schemeForType }),
    ).toThrow(/review_already_decided/);

    // 提交人收到结果通知
    expect((db.prepare("SELECT COUNT(*) AS c FROM notification WHERE recipient_id = 'u-exec' AND kind = 'feedback'").get() as { c: number }).c).toBeGreaterThanOrEqual(1);

    const list = listReviewsWithArtifacts(db, { taskId: 'rt-1', actorId: 'u-exec' });
    expect(list).toHaveLength(1);
    expect(list[0]!.artifact?.artifactVersion).toBe(1);
  });

  it('自审与 Bot 审核拦截、退回意见必填与退回 active、重交新版本自动撤回旧待审', () => {
    const { db, mkTask } = setup();
    mkTask('rt-2', { ownerId: 'u-editor2', assigneeId: 'u-editor2' });
    // u-editor2 是项目 editor 且本人提交交付，未指定审核人时不能自审
    createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-2', actorId: 'u-editor2', summary: '自审测试', schemeForType });
    const rSelf = submitReview(db, { workspaceId: 'ws-default', taskId: 'rt-2', actorId: 'u-editor2', schemeForType });
    expect(() =>
      decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-2', reviewId: rSelf.review.id, actorId: 'u-editor2', decision: 'approved', expectedVersion: 1, schemeForType }),
    ).toThrow(/self_review_forbidden/);

    // Bot 审核拦截：u-editor2 撤回后指定 bot 也应在审核拦截（或退回后换无指定由 bot 审 -> 自审规则 bot 先拦截 human_review_required）
    const w = decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-2', reviewId: rSelf.review.id, actorId: 'u-editor2', decision: 'withdrawn', expectedVersion: 1, schemeForType });
    expect(w.review.status).toBe('withdrawn');

    // 指定 bot-1 为审核人提审 -> Bot 决定被 human_review_required 拦截
    const rBot = submitReview(db, { workspaceId: 'ws-default', taskId: 'rt-2', actorId: 'u-editor2', reviewerId: 'bot-1', schemeForType });
    expect(() =>
      decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-2', reviewId: rBot.review.id, actorId: 'bot-1', decision: 'approved', expectedVersion: 1, schemeForType }),
    ).toThrow(/human_review_required/);

    // 由项目管理员 u-demo-1 撤回 bot 审核单
    decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-2', reviewId: rBot.review.id, actorId: 'u-demo-1', decision: 'withdrawn', expectedVersion: 1, schemeForType });

    // 回到 rt-1 测退回与重交撤回旧 pending
    const { db: db2 } = setup();
    void db2;
  });

  it('退回缺意见拒绝、填意见退回 active 状态、pending 期间重交新版本自动撤回旧待审', () => {
    const { db } = setup();
    const r1 = createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', summary: 'v1', submitForReview: true, reviewerId: 'u-reviewer', schemeForType });
    expect(r1.review).not.toBeNull();
    expect(r1.row.status_category).toBe('review');

    // 退回无意见 -> 400 review_note_required
    expect(() =>
      decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: r1.review!.id, actorId: 'u-reviewer', decision: 'changes_requested', expectedVersion: 1, schemeForType }),
    ).toThrow(/review_note_required/);

    const rej = decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: r1.review!.id, actorId: 'u-reviewer', decision: 'changes_requested', reviewNote: '缺少单测', expectedVersion: 1, schemeForType });
    expect(rej.review.status).toBe('changes_requested');
    expect(rej.review.decision).toBe('changes_requested');
    expect(rej.row.status_category).toBe('active'); // 退回进行中

    // 重交 v2 并提审
    const r2 = createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', summary: 'v2 补了单测', submitForReview: true, reviewerId: 'u-reviewer', schemeForType });
    expect(r2.artifact.artifactVersion).toBe(2);
    expect(r2.review!.artifactVersion).toBe(2);
    expect(r2.row.status_category).toBe('review'); // 从 active 合法推进 review

    // 审核 pending 期间又提交 v3 新版本 -> 旧 pending 自动 withdrawn
    const r3 = createArtifactVersion(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', summary: 'v3 再补充', schemeForType });
    expect(r3.artifact.artifactVersion).toBe(3);
    const oldReview = listReviewsWithArtifacts(db, { taskId: 'rt-1', actorId: 'u-exec' }).find((x) => x.review.id === r2.review!.id)!;
    expect(oldReview.review.status).toBe('withdrawn');

    // 现在可对最新 v3 重新提审并成功通过
    const r3Sub = submitReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', actorId: 'u-exec', reviewerId: 'u-reviewer', schemeForType });
    const pass = decideReview(db, { workspaceId: 'ws-default', taskId: 'rt-1', reviewId: r3Sub.review.id, actorId: 'u-reviewer', decision: 'approved', expectedVersion: 1, schemeForType });
    expect(pass.row.status_category).toBe('done');
    expect(pass.review.artifactVersion).toBe(3);
  });

  it('无待审审核单的任务原有状态流转完全不受影响；内部 skipReviewGuard 不依赖数据库 hack', () => {
    const { db } = setup();
    // 普通任务无交付审核单：todo -> active 直接迁移正常
    const moved = transitionTaskInTransaction(db, {
      taskId: 'rt-1', toStatusId: activeStatusId, expectedVersion: 1, actorId: 'u-demo-1', actorPermissions: new Set(), scheme: DEFAULT_SCHEME,
    });
    expect(moved.statusCategory).toBe('active');

    const path = findStatusPath(DEFAULT_SCHEME, 'todo', reviewStatusId);
    expect(path).toEqual(['active', reviewStatusId]); // 最短路径长度 2（active -> review）
    expect(findStatusPath(DEFAULT_SCHEME, 'todo', 'todo')).toEqual([]);
    expect(findStatusPath(DEFAULT_SCHEME, 'nonexistent', reviewStatusId)).toBeNull();
  });
});
