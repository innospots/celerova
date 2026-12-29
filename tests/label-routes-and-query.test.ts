import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listLabels, POST as createLabel } from '../src/app/api/v1/labels/route';
import { PATCH as patchLabel } from '../src/app/api/v1/labels/[id]/route';
import { GET as getTaskLabels, PUT as putTaskLabels } from '../src/app/api/v1/tasks/[id]/labels/route';
import { GET as getTaskById } from '../src/app/api/v1/tasks/[id]/route';
import { POST as queryTasks } from '../src/app/api/tasks/query/route';
import { GET as shellListLabels, POST as shellCreateLabel } from '../apps/web-shell/src/app/api/v1/labels/route';
import { PUT as shellPutTaskLabels } from '../apps/web-shell/src/app/api/v1/tasks/[id]/labels/route';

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

describe('标签字典、任务标签与标签筛选/分组接口', () => {
  it('CRUD 权限、任务标签 PUT/GET 与任务 JSON labelIds、QuerySpec 筛选与多值分组', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1 (ws admin, default project admin)

    // 新建两个标签
    const l1 = (await (await createLabel(req('/api/v1/labels', 'POST', { name: '回归测试', colorToken: 'sky' }, admin))).json()).label as { id: string; version: number };
    const l2 = (await (await createLabel(req('/api/v1/labels', 'POST', { name: '紧急发布', colorToken: 'rose' }, admin))).json()).label as { id: string };
    expect((await createLabel(req('/api/v1/labels', 'POST', { name: '回归测试' }, admin))).status).toBe(400); // 重名

    const lList = await listLabels(req('/api/v1/labels', 'GET', undefined, admin));
    expect(lList.status).toBe(200);
    expect(((await lList.json()).labels as unknown[])).toHaveLength(2);

    // 给默认项目任务 seed-1 设 [l1, l2]，seed-2 设 [l1]，seed-3 不设标签
    const put1 = await putTaskLabels(req('/api/v1/tasks/seed-1/labels', 'PUT', { labelIds: [l1.id, l2.id], expectedVersion: 1 }), ctx('seed-1'));
    expect(put1.status).toBe(200);
    const put1Body = await put1.json();
    expect(put1Body.task.labelIds).toHaveLength(2);
    expect(put1Body.task.version).toBe(2);

    expect((await putTaskLabels(req('/api/v1/tasks/seed-2/labels', 'PUT', { labelIds: [l1.id], expectedVersion: 1 }), ctx('seed-2'))).status).toBe(200);

    const getT = await getTaskById(req('/api/v1/tasks/seed-1'), ctx('seed-1'));
    expect((await getT.json()).task.labelIds.sort()).toEqual([l1.id, l2.id].sort());
    const getL = await getTaskLabels(req('/api/v1/tasks/seed-1/labels'), ctx('seed-1'));
    expect(((await getL.json()).labels as Array<{ id: string }>)).toHaveLength(2);

    // 乐观锁冲突与 viewer 权限（viewer 由另一路由层校验已覆盖，这里测 409 与 404）
    expect((await putTaskLabels(req('/api/v1/tasks/seed-1/labels', 'PUT', { labelIds: [l1.id], expectedVersion: 1 }), ctx('seed-1'))).status).toBe(409);
    expect((await putTaskLabels(req('/api/v1/tasks/missing/labels', 'PUT', { labelIds: [l1.id], expectedVersion: 1 }), ctx('missing'))).status).toBe(404);

    // 标签 eq 过滤：l2 只命中 seed-1
    const qEq = await (await queryTasks(req('/api/tasks/query', 'POST', { filter: { kind: 'cond', fieldId: 'labelIds', op: 'eq', value: l2.id } }))).json();
    expect(qEq.rowCount).toBe(1);
    expect(qEq.rows[0].id).toBe('seed-1');

    // in 过滤：l1 命中 seed-1、seed-2
    const qIn = await (await queryTasks(req('/api/tasks/query', 'POST', { filter: { kind: 'cond', fieldId: 'labelIds', op: 'in', value: [l1.id] } }))).json();
    expect(qIn.rowCount).toBe(2);

    // 与项目条件 AND 组合过滤（如 statusCategory=todo 且 labelIds=l1 -> seed-1, seed-2 都是 todo? seed-2 是 todo，都是 todo 则 2）
    const qAnd = await (await queryTasks(req('/api/tasks/query', 'POST', {
      filter: { kind: 'group', op: 'and', children: [
        { kind: 'cond', fieldId: 'labelIds', op: 'eq', value: l1.id },
        { kind: 'cond', fieldId: 'statusCategory', op: 'eq', value: 'todo' },
      ] },
    }))).json();
    expect(qAnd.rowCount).toBe(2);

    // empty 过滤：7 个种子 - 2 个有标签 = 5 个无标签任务
    const qEmpty = await (await queryTasks(req('/api/tasks/query', 'POST', { filter: { kind: 'cond', fieldId: 'labelIds', op: 'empty' } }))).json();
    expect(qEmpty.rowCount).toBe(5);

    // OR 中包含 label 条件 -> 拒绝（403 query_policy，防止条件被放宽）
    const qOr = await queryTasks(req('/api/tasks/query', 'POST', {
      filter: { kind: 'group', op: 'or', children: [
        { kind: 'cond', fieldId: 'labelIds', op: 'eq', value: l2.id },
        { kind: 'cond', fieldId: 'priority', op: 'eq', value: 'urgent' },
      ] },
    }));
    expect(qOr.status).toBe(403);

    // 按标签分组：组列表含 l1(2 个任务)、l2(1 个任务) 与 未设置(5 个)，唯一任务总数 rowCount=7
    const gRes = await queryTasks(req('/api/tasks/query', 'POST', { groupBy: ['labelIds'] }));
    expect(gRes.status).toBe(200);
    const gBody = await gRes.json();
    expect(gBody.rowCount).toBe(7);
    const groups = gBody.groups as Array<{ key: string; label: string; count: number }>;
    expect(groups.find((g) => g.key === l1.id)?.count).toBe(2);
    expect(groups.find((g) => g.key === l2.id)?.count).toBe(1);
    expect(groups.find((g) => g.key === '__empty__')?.count).toBe(5);

    // 指定 groupKey 展开组内明细
    const gChild = await (await queryTasks(req('/api/tasks/query', 'POST', { groupBy: ['labelIds'], groupKey: l2.id }))).json();
    expect(gChild.rowCount).toBe(1);
    expect(gChild.rows[0].id).toBe('seed-1');

    // 标签筛选仍在权限范围内（私有项目隔离不绕过 —— 已有 project scope 外层包裹）
    // 标签归档后不能新附加
    await patchLabel(req(`/api/v1/labels/${l2.id}`, 'PATCH', { lifecycle: 'archived', expectedVersion: 1 }, admin), ctx(l2.id));
    const putArchived = await putTaskLabels(req('/api/v1/tasks/seed-3/labels', 'PUT', { labelIds: [l2.id], expectedVersion: 1 }), ctx('seed-3'));
    expect(putArchived.status).toBe(400);
    // 已附着的 seed-1 继续保留归档 l2 允许（l1 也是原附着，或清空再保留）
    expect((await putTaskLabels(req('/api/v1/tasks/seed-1/labels', 'PUT', { labelIds: [l2.id], expectedVersion: 2 }), ctx('seed-1'))).status).toBe(200);

    // web-shell 路由登录态与读写
    expect((await shellListLabels(new Request('http://localhost/api/v1/labels'))).status).toBe(401);
    expect((await shellCreateLabel(req('/api/v1/labels', 'POST', { name: 'Shell标签' }, admin))).status).toBe(201);
    expect((await shellPutTaskLabels(req('/api/v1/tasks/seed-4/labels', 'PUT', { labelIds: [l1.id], expectedVersion: 1 }), ctx('seed-4'))).status).toBe(401);
  });
});
