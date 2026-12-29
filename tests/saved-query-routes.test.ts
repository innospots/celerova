import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listSQ, POST as createSQ } from '../src/app/api/v1/saved-queries/route';
import { GET as getSQ, PATCH as patchSQ, DELETE as deleteSQ } from '../src/app/api/v1/saved-queries/[id]/route';
import { POST as execSQ } from '../src/app/api/v1/saved-queries/[id]/execute/route';
import { POST as createProject } from '../src/app/api/v1/projects/route';
import { POST as createTask } from '../src/app/api/v1/tasks/route';
import { POST as createField } from '../src/app/api/v1/fields/route';
import { PATCH as patchField } from '../src/app/api/v1/fields/[id]/route';
import { GET as shellListSQ } from '../apps/web-shell/src/app/api/v1/saved-queries/route';
import { POST as shellExecSQ } from '../apps/web-shell/src/app/api/v1/saved-queries/[id]/execute/route';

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

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('SavedQuery REST 路由：共享、currentUser、权限与失效拦截', () => {
  it('currentUser 由执行人解析、team 共享不分享项目数据权限、personal 隔离', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1

    // u-1 和 u-demo-1 各建一个自己的任务（ownerId 默认创建者）
    const tU1 = (await (await createTask(req('/api/v1/tasks', 'POST', { title: 'U1 负责的任务' }, admin))).json()).task as { id: string; ownerId: string };
    const tDemo = (await (await createTask(req('/api/v1/tasks', 'POST', { title: 'Demo 负责的任务' }))).json()).task as { id: string; ownerId: string };
    expect(tU1.ownerId).toBe('u-1');
    expect(tDemo.ownerId).toBe('u-demo-1');

    // u-demo-1（无 cookie 根默认 actor）保存 ownerId = currentUser 的团队过滤标签
    const saved = (await (await createSQ(req('/api/v1/saved-queries', 'POST', {
      name: '我的负责的任务', share: 'team',
      filter: { kind: 'cond', fieldId: 'ownerId', op: 'eq', value: 'currentUser' },
    }))).json()).savedQuery as { id: string };
    expect(saved.id).toBeTruthy();

    // u-1 执行 -> 只拿到 ownerId = u-1 的任务（含 U1 任务，不含 Demo 任务）
    const execU1 = await execSQ(req(`/api/v1/saved-queries/${saved.id}/execute`, 'POST', {}, admin), ctx(saved.id));
    expect(execU1.status).toBe(200);
    const bodyU1 = await execU1.json();
    const idsU1 = (bodyU1.rows as Array<{ id: string }>).map((r) => r.id);
    expect(idsU1).toContain(tU1.id);
    expect(idsU1).not.toContain(tDemo.id);

    // u-demo-1 执行同一团队查询 -> 拿到 ownerId = u-demo-1 的任务
    const bodyDemo = await (await execSQ(req(`/api/v1/saved-queries/${saved.id}/execute`, 'POST', {}), ctx(saved.id))).json();
    const idsDemo = (bodyDemo.rows as Array<{ id: string }>).map((r) => r.id);
    expect(idsDemo).toContain(tDemo.id);
    expect(idsDemo).not.toContain(tU1.id);

    // personal 查询 u-1 不可见：列表不含、GET/execute 404
    const priv = (await (await createSQ(req('/api/v1/saved-queries', 'POST', { name: 'Demo私有查询' }))).json()).savedQuery as { id: string; version: number };
    const u1List = await (await listSQ(req('/api/v1/saved-queries', 'GET', undefined, admin))).json();
    expect((u1List.savedQueries as Array<{ id: string }>).some((q) => q.id === priv.id)).toBe(false);
    expect((await getSQ(req(`/api/v1/saved-queries/${priv.id}`, 'GET', undefined, admin), ctx(priv.id))).status).toBe(404);
    expect((await execSQ(req(`/api/v1/saved-queries/${priv.id}/execute`, 'POST', {}, admin), ctx(priv.id))).status).toBe(404);

    // u-1 建私有项目 P2，A 看不到 P2：u-1 保存 projectIds=[P2] 的 team 查询，u-demo-1 执行拿不到 P2 任务
    const p2 = (await (await createProject(req('/api/v1/projects', 'POST', { name: 'U1私有项目', visibility: 'private' }, admin))).json()).project as { id: string };
    const tP2 = (await (await createTask(req('/api/v1/tasks', 'POST', { title: 'P2里的秘密任务', projectId: p2.id }, admin))).json()).task as { id: string };
    const sqP2 = (await (await createSQ(req('/api/v1/saved-queries', 'POST', { name: 'P2范围共享查询', share: 'team', projectIds: [p2.id] }, admin))).json()).savedQuery as { id: string };

    const demoExecP2 = await (await execSQ(req(`/api/v1/saved-queries/${sqP2.id}/execute`, 'POST', {}), ctx(sqP2.id))).json();
    expect(demoExecP2.rowCount).toBe(0); // u-demo-1 无 P2 读权限
    const u1ExecP2 = await (await execSQ(req(`/api/v1/saved-queries/${sqP2.id}/execute`, 'POST', {}, admin), ctx(sqP2.id))).json();
    expect(u1ExecP2.rowCount).toBe(1);
    expect(u1ExecP2.rows[0].id).toBe(tP2.id);

    // 非 owner u-demo-1 修改/删除 u-1 的 team 查询 -> 403；owner 带错版本 -> 409
    expect((await patchSQ(req(`/api/v1/saved-queries/${sqP2.id}`, 'PATCH', { name: '改名', expectedVersion: 1 }), ctx(sqP2.id))).status).toBe(403);
    expect((await patchSQ(req(`/api/v1/saved-queries/${sqP2.id}`, 'PATCH', { name: '改名', expectedVersion: 9 }, admin), ctx(sqP2.id))).status).toBe(409);
    expect((await deleteSQ(req(`/api/v1/saved-queries/${priv.id}`, 'DELETE', { expectedVersion: 1 }), ctx(priv.id))).status).toBe(200);

    // web-shell 无 cookie 401、带 cookie 可执行
    expect((await shellListSQ(new Request('http://localhost/api/v1/saved-queries'))).status).toBe(401);
    expect((await shellExecSQ(req(`/api/v1/saved-queries/${saved.id}/execute`, 'POST', {}, admin), ctx(saved.id))).status).toBe(200);
  });

  it('保存后枚举停用导致配置失效：列表 health 标记失效且 execute 拒绝 422 不忽略条件', async () => {
    const admin = 'pactor_demo_session=admin';
    await createField(req('/api/v1/fields', 'POST', {
      fieldId: 'fld_sq_status', label: '阶段', valueType: 'enum',
      options: [{ value: 'alpha', label: 'Alpha' }, { value: 'beta', label: 'Beta' }],
    }, admin));

    const sq = (await (await createSQ(req('/api/v1/saved-queries', 'POST', {
      name: 'Alpha 筛选', filter: { kind: 'cond', fieldId: 'fld_sq_status', op: 'eq', value: 'alpha' },
    }, admin))).json()).savedQuery as { id: string };

    const beforeList = await (await listSQ(req('/api/v1/saved-queries', 'GET', undefined, admin))).json();
    expect(beforeList.savedQueries[0].health.valid).toBe(true);

    // 停用 alpha 选项
    expect((await patchField(req('/api/v1/fields/fld_sq_status', 'PATCH', { options: [{ value: 'alpha', label: 'Alpha', active: false }] }, admin), ctx('fld_sq_status'))).status).toBe(200);

    const afterList = await (await listSQ(req('/api/v1/saved-queries', 'GET', undefined, admin))).json();
    expect(afterList.savedQueries[0].health.valid).toBe(false);
    expect(afterList.savedQueries[0].health.issues.some((i: string) => i.includes('fld_sq_status'))).toBe(true);

    const exec = await execSQ(req(`/api/v1/saved-queries/${sq.id}/execute`, 'POST', {}, admin), ctx(sq.id));
    expect(exec.status).toBe(422);
    const eb = await exec.json();
    expect(eb.error).toBe('guard_rejected');
    expect(eb.reason).toBe('saved_query_invalid');
    expect(Array.isArray(eb.issues)).toBe(true);

    // 非法 AST 保存 400
    expect((await createSQ(req('/api/v1/saved-queries', 'POST', { name: '非法', filter: { kind: 'cond', fieldId: 'unknown_xyz', op: 'eq', value: 1 } }, admin))).status).toBe(400);
  });
});
