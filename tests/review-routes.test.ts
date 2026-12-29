import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listArtifacts, POST as createArtifact } from '../src/app/api/v1/tasks/[id]/artifacts/route';
import { GET as listReviews, POST as submitReviewRoute } from '../src/app/api/v1/tasks/[id]/reviews/route';
import { PATCH as decideReviewRoute } from '../src/app/api/v1/tasks/[id]/reviews/[reviewId]/route';
import { POST as legacyCommand } from '../src/app/api/tasks/commands/route';
import { GET as shellListArtifacts, POST as shellCreateArtifact } from '../apps/web-shell/src/app/api/v1/tasks/[id]/artifacts/route';
import { PATCH as shellDecide } from '../apps/web-shell/src/app/api/v1/tasks/[id]/reviews/[reviewId]/route';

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
const rctx = (id: string, reviewId: string) => ({ params: Promise.resolve({ id, reviewId }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('交付与审核 REST 闭环', () => {
  it('提交交付并提审、客户端伪造 skipReviewGuard 无法绕过守卫、指定审核人通过后进 done', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1

    const a1 = await createArtifact(req('/api/v1/tasks/seed-1/artifacts', 'POST', {
      title: '联调成果', summary: '**接口联调**完成', links: ['https://example.com/pr/99'],
    }, admin), ctx('seed-1'));
    expect(a1.status).toBe(201);
    const aBody = await a1.json();
    expect(aBody.artifact.artifactVersion).toBe(1);
    expect(aBody.review).toBeNull();

    const sub = await submitReviewRoute(req('/api/v1/tasks/seed-1/reviews', 'POST', { reviewerId: 'u-demo-1', criteria: '回归通过' }, admin), ctx('seed-1'));
    expect(sub.status).toBe(201);
    const subBody = await sub.json();
    const review = subBody.review as { id: string; status: string; version: number };
    expect(subBody.task.statusCategory).toBe('review');

    // 伪造 skipReviewGuard: true 的客户端 body 仍被服务端守卫拦截
    const bypass = await legacyCommand(req('/api/tasks/commands', 'POST', {
      type: 'task.move', itemId: 'seed-1', targetColumnKey: 'done', expectedVersion: subBody.task.version,
      skipReviewGuard: true,
    }));
    expect(bypass.status).toBe(422);
    expect((await bypass.json()).reason).toBe('artifact_review_pending');

    // 指定审核人 u-demo-1（无 cookie 根默认 actor）通过审核
    const pass = await decideReviewRoute(req(`/api/v1/tasks/seed-1/reviews/${review.id}`, 'PATCH', {
      decision: 'approved', reviewNote: '验收通过', expectedVersion: review.version,
    }), rctx('seed-1', review.id));
    expect(pass.status).toBe(200);
    const passBody = await pass.json();
    expect(passBody.review.status).toBe('approved');
    expect(passBody.task.statusCategory).toBe('done');

    const la = await (await listArtifacts(req('/api/v1/tasks/seed-1/artifacts'), ctx('seed-1'))).json();
    expect(la.artifacts).toHaveLength(1);
    const lr = await (await listReviews(req('/api/v1/tasks/seed-1/reviews'), ctx('seed-1'))).json();
    expect(lr.reviews).toHaveLength(1);
    expect(lr.reviews[0].artifact.artifactVersion).toBe(1);
  });

  it('一步提交并提审、退回缺意见 400 后填意见退回 active；web-shell 登录与权限隔离', async () => {
    const admin = 'pactor_demo_session=admin';
    // u-1 一步提交并提审，指定自己为审核人 -> 后端应 400 reviewer_cannot_be_submitter（u-1 为提交人）
    expect((await createArtifact(req('/api/v1/tasks/seed-2/artifacts', 'POST', {
      summary: '一版', submitForReview: true, reviewerId: 'u-1',
    }, admin), ctx('seed-2'))).status).toBe(400);

    // u-1 提交指定 u-demo-1 审核
    const r1 = await createArtifact(req('/api/v1/tasks/seed-2/artifacts', 'POST', {
      summary: 'v1 交付', submitForReview: true, reviewerId: 'u-demo-1',
    }, admin), ctx('seed-2'));
    expect(r1.status).toBe(201);
    const rb = await r1.json();
    const reviewId = rb.review.id as string;

    // 非指定审核人（u-1）试图通过 -> 403
    expect((await decideReviewRoute(req(`/api/v1/tasks/seed-2/reviews/${reviewId}`, 'PATCH', {
      decision: 'approved', expectedVersion: rb.review.version,
    }, admin), rctx('seed-2', reviewId))).status).toBe(403);

    // 指定审核人 u-demo-1 退回：无意见 400，有意见 200 且任务回 active
    expect((await decideReviewRoute(req(`/api/v1/tasks/seed-2/reviews/${reviewId}`, 'PATCH', {
      decision: 'changes_requested', expectedVersion: rb.review.version,
    }), rctx('seed-2', reviewId))).status).toBe(400);
    const rej = await decideReviewRoute(req(`/api/v1/tasks/seed-2/reviews/${reviewId}`, 'PATCH', {
      decision: 'changes_requested', reviewNote: '补一下边界测试', expectedVersion: rb.review.version,
    }), rctx('seed-2', reviewId));
    expect(rej.status).toBe(200);
    expect((await rej.json()).task.statusCategory).toBe('active');

    // 越权任务 404（跨私有项目不可见任务）
    expect((await listArtifacts(req('/api/v1/tasks/missing/artifacts'), ctx('missing'))).status).toBe(404);

    // web-shell 无 cookie 401，带 cookie 正常
    expect((await shellListArtifacts(new Request('http://localhost/api/v1/tasks/seed-3/artifacts'), ctx('seed-3'))).status).toBe(401);
    expect((await shellCreateArtifact(req('/api/v1/tasks/seed-3/artifacts', 'POST', { summary: 'shell交付' }, admin), ctx('seed-3'))).status).toBe(201);
    const shellR = await submitReviewRoute(req('/api/v1/tasks/seed-3/reviews', 'POST', { reviewerId: 'u-demo-1' }, admin), ctx('seed-3'));
    const shellRev = (await shellR.json()).review;
    expect((await shellDecide(req(`/api/v1/tasks/seed-3/reviews/${shellRev.id}`, 'PATCH', { decision: 'withdrawn', expectedVersion: shellRev.version }), rctx('seed-3', shellRev.id))).status).toBe(401); // 未带 cookie 401
  });
});
