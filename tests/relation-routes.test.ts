import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PUT as putParent } from '../src/app/api/v1/tasks/[id]/parent/route';
import { GET as listChildren } from '../src/app/api/v1/tasks/[id]/children/route';
import { GET as getRelations, POST as addRelation } from '../src/app/api/v1/tasks/[id]/relations/route';
import { DELETE as removeRelation } from '../src/app/api/v1/tasks/[id]/relations/[relationId]/route';
import { GET as getTaskById } from '../src/app/api/v1/tasks/[id]/route';
import { PUT as shellPutParent } from '../apps/web-shell/src/app/api/v1/tasks/[id]/parent/route';
import { POST as shellAddRelation } from '../apps/web-shell/src/app/api/v1/tasks/[id]/relations/route';
import { GET as shellGetRelations } from '../apps/web-shell/src/app/api/v1/tasks/[id]/relations/route';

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
const rctx = (id: string, relationId: string) => ({ params: Promise.resolve({ id, relationId }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('任务父子与依赖关系 REST 接口', () => {
  it('设置 parentId 并在任务 JSON 返回、子任务汇总、依赖防环与关系增删闭环', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1

    // seed-2 设父任务为 seed-1（默认项目 u-1 有管理权限）
    const p1 = await putParent(req('/api/v1/tasks/seed-2/parent', 'PUT', { parentId: 'seed-1', expectedVersion: 1 }), ctx('seed-2'));
    expect(p1.status).toBe(200);
    expect((await p1.json()).task.parentId).toBe('seed-1');

    // seed-3 也设 seed-1 为父任务
    expect((await putParent(req('/api/v1/tasks/seed-3/parent', 'PUT', { parentId: 'seed-1', expectedVersion: 1 }), ctx('seed-3'))).status).toBe(200);

    // 父任务成环：seed-1 parent = seed-2 -> 拒绝 422 parent_cycle_detected
    const cyc = await putParent(req('/api/v1/tasks/seed-1/parent', 'PUT', { parentId: 'seed-2', expectedVersion: 1 }), ctx('seed-1'));
    expect(cyc.status).toBe(422);
    expect((await cyc.json()).reason).toBe('parent_cycle_detected');

    // 子任务查询与汇总（seed-1 本身 done? seed-1 是 todo，默认子任务非 done）
    const ch = await listChildren(req('/api/v1/tasks/seed-1/children'), ctx('seed-1'));
    expect(ch.status).toBe(200);
    const chBody = await ch.json();
    expect(chBody.summary.totalCount).toBe(2);
    expect(chBody.items.map((x: { id: string }) => x.id).sort()).toEqual(['seed-2', 'seed-3']);

    // 任务详情 JSON 带 parentId
    const getS2 = await (await getTaskById(req('/api/v1/tasks/seed-2'), ctx('seed-2'))).json();
    expect(getS2.task.parentId).toBe('seed-1');

    // 添加依赖 seed-2 depends_on seed-3（首次 201，重复 200 幂等）
    const rAdd = await addRelation(req('/api/v1/tasks/seed-2/relations', 'POST', { targetTaskId: 'seed-3', type: 'depends_on' }, admin), ctx('seed-2'));
    expect(rAdd.status).toBe(201);
    const relId = (await rAdd.json()).relation.id as string;
    expect((await addRelation(req('/api/v1/tasks/seed-2/relations', 'POST', { targetTaskId: 'seed-3', type: 'depends_on' }, admin), ctx('seed-2'))).status).toBe(200);

    // 反向 seed-3 depends_on seed-2 -> 依赖环 422
    const dCyc = await addRelation(req('/api/v1/tasks/seed-3/relations', 'POST', { targetTaskId: 'seed-2', type: 'depends_on' }), ctx('seed-3'));
    expect(dCyc.status).toBe(422);
    expect((await dCyc.json()).reason).toBe('dependency_cycle_detected');

    const relView = await (await getRelations(req('/api/v1/tasks/seed-2/relations'), ctx('seed-2'))).json();
    expect(relView.dependencies).toHaveLength(1);
    expect(relView.unmetDependencyCount).toBeGreaterThanOrEqual(1);

    // 删除关系版本与权限
    expect((await removeRelation(req(`/api/v1/tasks/seed-2/relations/${relId}`, 'DELETE', { expectedVersion: 9 }, admin), rctx('seed-2', relId))).status).toBe(409);
    expect((await removeRelation(req(`/api/v1/tasks/seed-2/relations/${relId}`, 'DELETE', { expectedVersion: 1 }, admin), rctx('seed-2', relId))).status).toBe(200);
    expect((await removeRelation(req(`/api/v1/tasks/seed-2/relations/${relId}`, 'DELETE', { expectedVersion: 1 }, admin), rctx('seed-2', relId))).status).toBe(404);

    // web-shell 鉴权
    expect((await shellPutParent(req('/api/v1/tasks/seed-4/parent', 'PUT', { parentId: 'seed-1', expectedVersion: 1 }), ctx('seed-4'))).status).toBe(401);
    expect((await shellPutParent(req('/api/v1/tasks/seed-4/parent', 'PUT', { parentId: 'seed-1', expectedVersion: 1 }, admin), ctx('seed-4'))).status).toBe(200);
    expect((await shellAddRelation(req('/api/v1/tasks/seed-4/relations', 'POST', { targetTaskId: 'seed-5' }, admin), ctx('seed-4'))).status).toBe(201);
    expect((await shellGetRelations(new Request('http://localhost/api/v1/tasks/seed-4/relations'), ctx('seed-4'))).status).toBe(401);
  });
});
