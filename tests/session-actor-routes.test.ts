import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { parseCookieHeader, resolveRequestActorId } from '../src/modules/server/session-actor';
import { POST as rootCreateTask, GET as rootListTasks } from '../src/app/api/v1/tasks/route';
import { POST as shellQuery } from '../apps/web-shell/src/app/api/tasks/query/route';
import { POST as shellCommand } from '../apps/web-shell/src/app/api/tasks/commands/route';
import { POST as shellCreateTask, GET as shellListTasks } from '../apps/web-shell/src/app/api/v1/tasks/route';
import { GET as shellListProjects } from '../apps/web-shell/src/app/api/v1/projects/route';
import { POST as shellCreateField } from '../apps/web-shell/src/app/api/v1/fields/route';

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

const req = (url: string, opts?: { method?: string; body?: unknown; cookie?: string; headers?: Record<string, string> }) =>
  new Request(`http://localhost${url}`, {
    method: opts?.method ?? 'GET',
    ...(opts?.body !== undefined || opts?.cookie || opts?.headers
      ? {
          headers: {
            ...(opts?.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...(opts?.cookie ? { cookie: opts.cookie } : {}),
            ...(opts?.headers ?? {}),
          },
        }
      : {}),
    ...(opts?.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('session → actor 身份绑定', () => {
  it('cookie 解析与 session 解析规则：不信任伪造头、非法 cookie 401、两种回退模式', () => {
    expect(parseCookieHeader('a=1; pactor_demo_session=admin; b=hello%20world')).toEqual({
      a: '1', pactor_demo_session: 'admin', b: 'hello world',
    });

    expect(resolveRequestActorId(req('/x', { cookie: 'pactor_demo_session=admin' }), 'session-required')).toEqual({ ok: true, actorId: 'u-1' });
    // 伪造 x-actor-id 头被忽略
    expect(resolveRequestActorId(req('/x', { headers: { 'x-actor-id': 'u-other' } }), 'session-required')).toMatchObject({ ok: false });
    expect(resolveRequestActorId(req('/x', { cookie: 'pactor_demo_session=admin', headers: { 'x-actor-id': 'u-other' } }), 'session-required')).toEqual({ ok: true, actorId: 'u-1' });
    // 非空未知 session cookie 不回退到高权限默认用户
    expect(resolveRequestActorId(req('/x', { cookie: 'pactor_demo_session=evil' }), 'session-or-default')).toMatchObject({
      ok: false, result: { status: 401 },
    });
    // 无 cookie 时两种模式行为不同
    expect(resolveRequestActorId(req('/x'), 'session-required')).toMatchObject({ ok: false, result: { status: 401 } });
    expect(resolveRequestActorId(req('/x'), 'session-or-default')).toEqual({ ok: true, actorId: 'u-demo-1' });
  });

  it('根路由有 session cookie 按 session 归属任务、无 cookie 保持默认 actor；web-shell 强制登录态', async () => {
    const anonRoot = await rootCreateTask(req('/api/v1/tasks', { method: 'POST', body: { title: 'Root anon task' } }));
    expect(anonRoot.status).toBe(201);
    expect(((await anonRoot.json()).task as { createdBy: string }).createdBy).toBe('u-demo-1');

    const adminCookie = 'pactor_demo_session=admin';
    const sessionRoot = await rootCreateTask(req('/api/v1/tasks', { method: 'POST', cookie: adminCookie, body: { title: 'Root admin task' } }));
    expect(sessionRoot.status).toBe(201);
    expect(((await sessionRoot.json()).task as { createdBy: string }).createdBy).toBe('u-1');

    expect((await rootCreateTask(req('/api/v1/tasks', { method: 'POST', cookie: 'pactor_demo_session=bad', body: { title: 'Bad' } }))).status).toBe(401);
    expect((await rootListTasks(req('/api/v1/tasks', { cookie: 'pactor_demo_session=bad' }))).status).toBe(401);

    // web-shell 未登录全部 401
    expect((await shellQuery(req('/api/tasks/query', { method: 'POST', body: { limit: 10 } }))).status).toBe(401);
    expect((await shellCommand(req('/api/tasks/commands', { method: 'POST', body: { type: 'task.create', title: 'X' } }))).status).toBe(401);
    expect((await shellCreateTask(req('/api/v1/tasks', { method: 'POST', body: { title: 'NoAuth' } }))).status).toBe(401);
    expect((await shellListProjects(req('/api/v1/projects'))).status).toBe(401);
    expect((await shellCreateField(req('/api/v1/fields', { method: 'POST', body: { label: 'X', valueType: 'text' } }))).status).toBe(401);

    // 登录后 web-shell 正常读写，且归属 u-1
    const q = await shellQuery(req('/api/tasks/query', { method: 'POST', cookie: adminCookie, body: { limit: 50 } }));
    expect(q.status).toBe(200);
    expect((await q.json()).rowCount).toBeGreaterThanOrEqual(7); // 种子任务对 u-1 可见

    const st = await shellCreateTask(req('/api/v1/tasks', { method: 'POST', cookie: adminCookie, body: { title: 'Shell admin task' } }));
    expect(st.status).toBe(201);
    expect(((await st.json()).task as { createdBy: string }).createdBy).toBe('u-1');

    // 不同请求并发使用各自 actor，不共享闭包身份
    const [r1, r2, r3] = await Promise.all([
      rootCreateTask(req('/api/v1/tasks', { method: 'POST', body: { title: 'Concurrent default' } })),
      rootCreateTask(req('/api/v1/tasks', { method: 'POST', cookie: adminCookie, body: { title: 'Concurrent admin' } })),
      shellCreateTask(req('/api/v1/tasks', { method: 'POST', cookie: adminCookie, body: { title: 'Concurrent shell admin' } })),
    ]);
    expect((((await r1.json()).task as { createdBy: string }).createdBy)).toBe('u-demo-1');
    expect((((await r2.json()).task as { createdBy: string }).createdBy)).toBe('u-1');
    expect((((await r3.json()).task as { createdBy: string }).createdBy)).toBe('u-1');

    const listRes = await shellListTasks(req('/api/v1/tasks?limit=50', { cookie: adminCookie }));
    expect(listRes.status).toBe(200);
  });
});
