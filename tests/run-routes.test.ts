import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listProfiles, POST as createProfile } from '../src/app/api/v1/agent-profiles/route';
import { GET as getProfile, PATCH as patchProfile } from '../src/app/api/v1/agent-profiles/[id]/route';
import { GET as listTaskRuns, POST as createTaskRun } from '../src/app/api/v1/tasks/[id]/runs/route';
import { GET as getRun } from '../src/app/api/v1/runs/[id]/route';
import { POST as claimRun } from '../src/app/api/v1/runs/[id]/claim/route';
import { POST as heartbeatRun } from '../src/app/api/v1/runs/[id]/heartbeat/route';
import { POST as postEvents } from '../src/app/api/v1/runs/[id]/events/route';
import { POST as reportRun } from '../src/app/api/v1/runs/[id]/report/route';
import { POST as controlRun } from '../src/app/api/v1/runs/[id]/control/route';

import { GET as shellListProfiles, POST as shellCreateProfile } from '../apps/web-shell/src/app/api/v1/agent-profiles/route';
import { POST as shellCreateTaskRun } from '../apps/web-shell/src/app/api/v1/tasks/[id]/runs/route';
import { POST as shellClaimRun } from '../apps/web-shell/src/app/api/v1/runs/[id]/claim/route';

import { getDefaultTaskDatabase } from '../src/modules/server/default-handlers';

function resetGlobals() {
  const gs = globalThis as unknown as {
    __celerovaTaskDb?: { close(): void };
    __celerovaTaskHandlers?: unknown;
    __celerovaProjectHandlers?: unknown;
  };
  gs.__celerovaTaskDb?.close();
  delete gs.__celerovaTaskDb;
  delete gs.__celerovaTaskHandlers;
  delete gs.__celerovaProjectHandlers;
}

const req = (url: string, method = 'GET', body?: unknown, cookie?: string) =>
  new Request(`http://localhost${url}`, {
    method,
    ...((body !== undefined || cookie)
      ? {
          headers: {
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(cookie ? { cookie } : {}),
          },
        }
      : {}),
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ridCtx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
  delete process.env.TASK_ACTOR_ID;
});

describe('AgentProfile 与 Run REST 路由', () => {
  it('根路由全闭环：注册档案、PATCH 乐观锁、建 Run、claim 才发 token、心跳/事件/取消/晚到隔离', async () => {
    const admin = 'pactor_demo_session=admin';
    const created = await createProfile(req('/api/v1/agent-profiles', 'POST', { name: '路由 Bot', projectIds: ['proj-default'], controlCaps: { pause: true } }, admin));
    expect(created.status).toBe(201);
    const profile = (await created.json()).profile;
    expect(profile.id).toBeTruthy();

    const list = await listProfiles(req('/api/v1/agent-profiles', 'GET', undefined, admin));
    expect((await list.json()).profiles.some((p: { id: string }) => p.id === profile.id)).toBe(true);

    const got = await getProfile(req(`/api/v1/agent-profiles/${profile.id}`, 'GET'), ctx(profile.id));
    expect(got.status).toBe(200);
    expect((await got.json()).profile.id).toBe(profile.id);

    const patched = await patchProfile(req(`/api/v1/agent-profiles/${profile.id}`, 'PATCH', { expectedVersion: 1, maxAttempts: 2 }, admin), ctx(profile.id));
    expect(patched.status).toBe(200);
    expect((await patched.json()).profile.maxAttempts).toBe(2);
    const stalePatch = await patchProfile(req(`/api/v1/agent-profiles/${profile.id}`, 'PATCH', { expectedVersion: 1, maxAttempts: 3 }, admin), ctx(profile.id));
    expect(stalePatch.status).toBe(409);

    const runRes = await createTaskRun(req('/api/v1/tasks/seed-1/runs', 'POST', { profileId: profile.id }, admin), ctx('seed-1'));
    expect(runRes.status).toBe(201);
    const run = (await runRes.json()).run;
    expect(run.status).toBe('queued');
    expect('leaseToken' in run).toBe(false);

    const taskRuns = await listTaskRuns(req('/api/v1/tasks/seed-1/runs', 'GET', undefined, admin), ctx('seed-1'));
    const listBody = await taskRuns.json();
    expect(listBody.activeRun.id).toBe(run.id);
    expect(listBody.runs[0]).not.toHaveProperty('leaseToken');

    const claimRes = await claimRun(req(`/api/v1/runs/${run.id}/claim`, 'POST', {}, admin), ridCtx(run.id));
    expect(claimRes.status).toBe(200);
    const claimBody = await claimRes.json();
    expect(claimBody.ok).toBe(true);
    expect(claimBody.leaseToken).toBeTruthy();
    const leaseToken = claimBody.leaseToken as string;

    const dupClaim = await claimRun(req(`/api/v1/runs/${run.id}/claim`, 'POST', {}, admin), ridCtx(run.id));
    expect(dupClaim.status).toBe(422);

    const hbRes = await heartbeatRun(req(`/api/v1/runs/${run.id}/heartbeat`, 'POST', { leaseToken, progress: 25 }, admin), ridCtx(run.id));
    expect(hbRes.status).toBe(200);
    const hbBody = await hbRes.json();
    expect(hbBody.ok).toBe(true);
    expect(hbBody.run.progress).toBe(25);

    const evRes = await postEvents(req(`/api/v1/runs/${run.id}/events`, 'POST', { leaseToken, events: [{ eventId: 'ev-r1', type: 'log', message: 'hello' }] }, admin), ridCtx(run.id));
    expect(evRes.status).toBe(200);
    const evBody = await evRes.json();
    expect(evBody.inserted).toBe(1);
    expect(evBody.stale).toBe(false);

    const detailBefore = await getRun(req(`/api/v1/runs/${run.id}`, 'GET', undefined, admin), ridCtx(run.id));
    const detailBody = await detailBefore.json();
    expect('leaseToken' in detailBody.run).toBe(false);
    expect(detailBody.run.hasLease).toBe(true);

    const cancelRes = await controlRun(req(`/api/v1/runs/${run.id}/control`, 'POST', { action: 'cancel', expectedVersion: hbBody.run.version }, admin), ridCtx(run.id));
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).run.status).toBe('canceled');

    const lateRes = await reportRun(req(`/api/v1/runs/${run.id}/report`, 'POST', { leaseToken, status: 'succeeded', message: '晚到成功' }, admin), ridCtx(run.id));
    expect(lateRes.status).toBe(200);
    const lateBody = await lateRes.json();
    expect(lateBody.stale).toBe(true);
    expect(lateBody.run.status).toBe('canceled');

    const finalDetail = await (await getRun(req(`/api/v1/runs/${run.id}`, 'GET', undefined, admin), ridCtx(run.id))).json();
    expect(finalDetail.events.some((e: { isStale: boolean; type: string }) => e.isStale && e.type === 'late_result')).toBe(true);
  });

  it('乐观锁、权限与参数错误映射正确', async () => {
    const admin = 'pactor_demo_session=admin';
    const profile = (await (await createProfile(req('/api/v1/agent-profiles', 'POST', { name: '权限 Bot', projectIds: ['proj-default'] }, admin))).json()).profile;
    expect((await createProfile(req('/api/v1/agent-profiles', 'POST', {}, admin))).status).toBe(400);

    const badControl = await createTaskRun(req('/api/v1/tasks/seed-1/runs', 'POST', { profileId: 'missing' }, admin), ctx('seed-1'));
    expect(badControl.status).toBe(400);
    expect((await listTaskRuns(req('/api/v1/tasks/no-such/runs', 'GET', undefined, admin), ctx('no-such'))).status).toBe(404);
    expect((await getProfile(req('/api/v1/agent-profiles/missing', 'GET'), ctx('missing'))).status).toBe(404);

    const run = (await (await createTaskRun(req('/api/v1/tasks/seed-1/runs', 'POST', { profileId: profile.id }, admin), ctx('seed-1'))).json()).run;
    const ctl = await controlRun(req(`/api/v1/runs/${run.id}/control`, 'POST', { action: 'cancel', expectedVersion: 999 }, admin), ridCtx(run.id));
    expect(ctl.status).toBe(409);

    await patchProfile(req(`/api/v1/agent-profiles/${profile.id}`, 'PATCH', { expectedVersion: 1, enabled: false }, admin), ctx(profile.id));
    const onDisabled = await createTaskRun(req('/api/v1/tasks/seed-2/runs', 'POST', { profileId: profile.id }, admin), ctx('seed-2'));
    expect(onDisabled.status).toBe(422);
    expect((await onDisabled.json()).reason).toBe('agent_profile_disabled');

    // 非管理员 workspace 成员禁止创建 profile
    const db = getDefaultTaskDatabase();
    const now = new Date().toISOString();
    db.prepare("INSERT INTO principal (id, kind, name, status, created_at, updated_at) VALUES ('u-plain', 'user', '普通成员', 'active', ?, ?)").run(now, now);
    db.prepare("INSERT INTO membership (workspace_id, principal_id, role, created_at) VALUES ('ws-default', 'u-plain', 'member', ?)").run(now);
    process.env.TASK_ACTOR_ID = 'u-plain';
    const forbidden = await createProfile(req('/api/v1/agent-profiles', 'POST', { name: '越权 Bot' }));
    expect(forbidden.status).toBe(403);
  });

  it('web-shell 路由未登录 401，带会话 cookie 正常闭环', async () => {
    expect((await shellListProfiles(req('http://localhost:3000/api/v1/agent-profiles'))).status).toBe(401);
    expect((await shellCreateProfile(req('http://localhost:3000/api/v1/agent-profiles', 'POST', { name: 'x' }))).status).toBe(401);

    const cookie = 'pactor_demo_session=admin';
    const shellList = await shellListProfiles(req('http://localhost:3000/api/v1/agent-profiles', 'GET', undefined, cookie));
    expect(shellList.status).toBe(200);

    const created = await shellCreateProfile(req('http://localhost:3000/api/v1/agent-profiles', 'POST', { name: 'Shell Bot', projectIds: ['proj-default'] }, cookie));
    expect(created.status).toBe(201);
    const profile = (await created.json()).profile;

    const runRes = await shellCreateTaskRun(req('http://localhost:3000/api/v1/tasks/seed-3/runs', 'POST', { profileId: profile.id }, cookie), ctx('seed-3'));
    expect(runRes.status).toBe(201);
    const run = (await runRes.json()).run;

    const unauthClaim = await shellClaimRun(req('http://localhost:3000/api/v1/runs/' + run.id + '/claim', 'POST', {}), ridCtx(run.id));
    expect(unauthClaim.status).toBe(401);
    const claim = await shellClaimRun(req('http://localhost:3000/api/v1/runs/' + run.id + '/claim', 'POST', {}, cookie), ridCtx(run.id));
    expect(claim.status).toBe(200);
    expect((await claim.json()).leaseToken).toBeTruthy();
  });

  it('HTTP 闭环：report 携带 artifact 自动落档送审、PATCH 审核通过任务完成，公开 artifacts 忽略伪造 submittedBy', async () => {
    const admin = 'pactor_demo_session=admin';
    const { PATCH: decideReviewRoute } = await import('../src/app/api/v1/tasks/[id]/reviews/[reviewId]/route');
    const { POST: createArtifactRoute } = await import('../src/app/api/v1/tasks/[id]/artifacts/route');

    const profile = (await (await createProfile(req('/api/v1/agent-profiles', 'POST', { name: '闭环 Bot', projectIds: ['proj-default'] }, admin))).json()).profile;
    const run = (await (await createTaskRun(req('/api/v1/tasks/seed-4/runs', 'POST', { profileId: profile.id }, admin), ctx('seed-4'))).json()).run;
    const claim = (await (await claimRun(req(`/api/v1/runs/${run.id}/claim`, 'POST', {}, admin), ridCtx(run.id))).json());

    const reportRes = await reportRun(req(`/api/v1/runs/${run.id}/report`, 'POST', {
      leaseToken: claim.leaseToken,
      status: 'succeeded',
      message: '执行完成',
      artifact: { title: 'HTTP 交付物 v1', summary: '自动交付说明', links: ['https://example.com/a'] },
      submitForReview: true,
      reviewerId: 'u-1',
      criteria: '自检验收',
    }, admin), ridCtx(run.id));
    expect(reportRes.status).toBe(200);
    const reportBody = await reportRes.json();
    expect(reportBody.artifact).toBeTruthy();
    expect(reportBody.artifact.runId).toBe(run.id);
    expect(reportBody.artifact.submittedBy).toBe(profile.principalId);
    expect(reportBody.review.status).toBe('pending');
    expect(reportBody.task.statusCategory).toBe('review');

    const decRes = await decideReviewRoute(
      req(`/api/v1/tasks/seed-4/reviews/${reportBody.review.id}`, 'PATCH', { decision: 'approved', expectedVersion: reportBody.review.version }, admin),
      { params: Promise.resolve({ id: 'seed-4', reviewId: reportBody.review.id }) },
    );
    expect(decRes.status).toBe(200);
    const decBody = await decRes.json();
    expect(decBody.review.status).toBe('approved');
    expect(decBody.task.statusCategory).toBe('done');

    // 伪造 submittedByOverride 不应被公开接口接受：提交人仍是当前 actor u-1
    const artRes = await createArtifactRoute(req('/api/v1/tasks/seed-5/artifacts', 'POST', {
      title: '普通交付', submittedByOverride: 'bot-fake', runId: run.id,
    }, admin), ctx('seed-5'));
    expect(artRes.status).toBe(400); // run.id 属于 seed-4 而非 seed-5 -> invalid_run_id

    const artOkRes = await createArtifactRoute(req('/api/v1/tasks/seed-5/artifacts', 'POST', {
      title: '普通交付', submittedByOverride: 'bot-fake',
    }, admin), ctx('seed-5'));
    expect(artOkRes.status).toBe(201);
    expect((await artOkRes.json()).artifact.submittedBy).toBe('u-1');
  });
});
