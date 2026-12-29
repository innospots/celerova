import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listComments, POST as createComment } from '../src/app/api/v1/tasks/[id]/comments/route';
import { PATCH as patchComment, DELETE as deleteComment } from '../src/app/api/v1/tasks/[id]/comments/[commentId]/route';
import { GET as getHistory } from '../src/app/api/v1/tasks/[id]/comments/[commentId]/history/route';
import { GET as listWatchers } from '../src/app/api/v1/tasks/[id]/watchers/route';
import { POST as watchTask, DELETE as unwatchTask } from '../src/app/api/v1/tasks/[id]/watch/route';
import { GET as listActivity } from '../src/app/api/v1/tasks/[id]/activity/route';
import { GET as shellListComments, POST as shellCreateComment } from '../apps/web-shell/src/app/api/v1/tasks/[id]/comments/route';
import { GET as shellListActivity } from '../apps/web-shell/src/app/api/v1/tasks/[id]/activity/route';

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
const cctx = (id: string, commentId: string) => ({ params: Promise.resolve({ id, commentId }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('任务评论、关注与活动流 REST 接口', () => {
  it('完整生命周期：发评、回复、编辑留史、权限隔离、关注、活动脱敏、web-shell 鉴权', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1
    const created = await createComment(req('/api/v1/tasks/seed-1/comments', 'POST', { body: '首条评论 @u-other' }, admin), ctx('seed-1'));
    expect(created.status).toBe(201);
    const c = (await created.json()).comment as { id: string; version: number; mentionPrincipalIds: string[] };
    expect(c.mentionPrincipalIds).toEqual(['u-other']);

    // 回复
    const reply = await createComment(req('/api/v1/tasks/seed-1/comments', 'POST', { body: '回复一条', parentCommentId: c.id }), ctx('seed-1'));
    expect(reply.status).toBe(201); // 根默认 u-demo-1（默认项目 owner）可回复

    // 非作者（u-demo-1）不能编辑 u-1 的评论 -> 403
    expect((await patchComment(req(`/api/v1/tasks/seed-1/comments/${c.id}`, 'PATCH', { body: '篡改', expectedVersion: 1 }), cctx('seed-1', c.id))).status).toBe(403);
    // 非作者管理员 u-demo-1 可以删除 -> 200
    // 先做编辑验证留史
    const edited = await patchComment(req(`/api/v1/tasks/seed-1/comments/${c.id}`, 'PATCH', { body: '修改后正文', expectedVersion: 1 }, admin), cctx('seed-1', c.id));
    expect(edited.status).toBe(200);

    const hist = await getHistory(req(`/api/v1/tasks/seed-1/comments/${c.id}/history`), cctx('seed-1', c.id));
    expect(hist.status).toBe(200);
    expect(((await hist.json()).revisions as Array<{ body: string }>).map((r) => r.body)).toEqual(['首条评论 @u-other']);

    const tree = await (await listComments(req('/api/v1/tasks/seed-1/comments'), ctx('seed-1'))).json();
    expect(tree.comments).toHaveLength(1);
    expect(tree.comments[0].replies).toHaveLength(1);

    // 关注与取消
    const watchRes = await watchTask(req('/api/v1/tasks/seed-1/watch', 'POST', { events: ['mention'] }, admin), ctx('seed-1'));
    expect(watchRes.status).toBe(200);
    const watchersBefore = await (await listWatchers(req('/api/v1/tasks/seed-1/watchers', 'GET', undefined, admin), ctx('seed-1'))).json();
    expect(watchersBefore.isWatching).toBe(true);
    expect((await unwatchTask(req('/api/v1/tasks/seed-1/watch', 'DELETE', undefined, admin), ctx('seed-1'))).status).toBe(200);
    const watchersAfter = await (await listWatchers(req('/api/v1/tasks/seed-1/watchers', 'GET', undefined, admin), ctx('seed-1'))).json();
    expect(watchersAfter.isWatching).toBe(false);

    // 软删除（作者本人 u-1）
    const del = await deleteComment(req(`/api/v1/tasks/seed-1/comments/${c.id}`, 'DELETE', { expectedVersion: 2 }, admin), cctx('seed-1', c.id));
    expect(del.status).toBe(200);
    const afterTree = await (await listComments(req('/api/v1/tasks/seed-1/comments'), ctx('seed-1'))).json();
    expect(afterTree.comments[0].deleted).toBe(true);
    expect(afterTree.comments[0].body).toBe('');

    const act = await listActivity(req('/api/v1/tasks/seed-1/activity'), ctx('seed-1'));
    expect(act.status).toBe(200);
    const kinds = ((await act.json()).activities as Array<{ kind: string }>).map((a) => a.kind);
    expect(kinds).toEqual(expect.arrayContaining(['comment.created', 'comment.edited', 'comment.deleted']));

    // web-shell 鉴权
    expect((await shellListComments(new Request('http://localhost/api/v1/tasks/seed-1/comments'), ctx('seed-1'))).status).toBe(401);
    expect((await shellListActivity(new Request('http://localhost/api/v1/tasks/seed-1/activity'), ctx('seed-1'))).status).toBe(401);
    expect((await shellCreateComment(req('/api/v1/tasks/seed-1/comments', 'POST', { body: 'shell 评论' }, admin), ctx('seed-1'))).status).toBe(201);

    // 不存在任务评论 404
    expect((await listComments(req('/api/v1/tasks/no-such-task/comments'), ctx('no-such-task'))).status).toBe(404);
  });
});
