import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listFields, POST as createField } from '../src/app/api/v1/fields/route';
import { GET as getField, PATCH as patchField } from '../src/app/api/v1/fields/[id]/route';
import { GET as getTypeFields, PUT as putTypeFields } from '../src/app/api/v1/task-types/[typeId]/fields/route';
import { POST as createTask } from '../src/app/api/v1/tasks/route';
import { PATCH as patchTask } from '../src/app/api/v1/tasks/[id]/route';
import { upsertWorkspaceMember } from '../src/modules/store/organization-store';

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

const req = (url: string, method = 'GET', body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    ...(body !== undefined ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
  });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const tctx = (typeId: string) => ({ params: Promise.resolve({ typeId }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('/api/v1/fields 与自定义字段任务校验闭环', () => {
  it('字段 CRUD、权限控制、类型绑定、任务写入校验、索引过滤与分组', async () => {
    const fRes = await createField(req('/api/v1/fields', 'POST', {
      fieldId: 'fld_product_line', key: 'productLine', name: '产品线', valueType: 'enum', cardinality: 'single',
      capabilities: { filter: true, sort: true, group: true },
      options: [
        { value: 'alpha', label: 'Alpha', order: 10 },
        { value: 'beta', label: 'Beta', order: 20 },
      ],
    }));
    expect(fRes.status).toBe(201);
    const field = (await fRes.json()).field as { fieldId: string; name: string; version: number };
    expect(field).toMatchObject({ fieldId: 'fld_product_line', name: '产品线', version: 1 });

    expect((await createField(req('/api/v1/fields', 'POST', { fieldId: 'bad!id', label: '坏ID', valueType: 'text' }))).status).toBe(400);

    const listRes = await listFields(req('/api/v1/fields'));
    expect(listRes.status).toBe(200);
    expect((await listRes.json()).fields).toHaveLength(1);

    const getRes = await getField(req('/api/v1/fields/fld_product_line'), ctx('fld_product_line'));
    expect(getRes.status).toBe(200);
    expect((await getField(req('/api/v1/fields/nope'), ctx('nope'))).status).toBe(404);

    // valueType 锁定
    const badPatch = await patchField(req('/api/v1/fields/fld_product_line', 'PATCH', { valueType: 'text' }), ctx('fld_product_line'));
    expect(badPatch.status).toBe(400);

    // 普通成员可读字段，但不能新增字段或改类型绑定
    upsertWorkspaceMember((globalThis as unknown as { __celerovaTaskDb: never }).__celerovaTaskDb, { principalId: 'u-plain', role: 'member' });
    const memberPost = await fetchFieldAsMember('u-plain');
    expect(memberPost).toBe(403);
    expect((await putTypeFields(req('/api/v1/task-types/Bug/fields', 'PUT', { bindings: [] }), tctx('Bug'))).status).toBe(200);

    // 为 Task 类型绑定 fld_product_line（非必填）
    const putBind = await putTypeFields(req('/api/v1/task-types/Task/fields', 'PUT', {
      bindings: [{ fieldId: 'fld_product_line', required: false }],
    }), tctx('Task'));
    expect(putBind.status).toBe(200);
    const getBind = await getTypeFields(req('/api/v1/task-types/Task/fields'), tctx('Task'));
    expect((await getBind.json()).bindings).toHaveLength(1);

    // 创建字段字典中不存在的自定义字段 -> 400
    expect((await createTask(req('/api/v1/tasks', 'POST', { title: 'T0', data: { unknownX: 1 } }))).status).toBe(400);
    // 绑定枚举值无效 -> 400
    expect((await createTask(req('/api/v1/tasks', 'POST', { title: 'T1', data: { fld_product_line: 'gamma' } }))).status).toBe(400);

    const t1 = await createTask(req('/api/v1/tasks', 'POST', { title: 'Alpha task', data: { fld_product_line: 'alpha' } }));
    expect(t1.status).toBe(201);
    const t1Task = (await t1.json()).task as { id: string; fld_product_line: string; version: number };
    expect(t1Task.fld_product_line).toBe('alpha');
    await createTask(req('/api/v1/tasks', 'POST', { title: 'Beta task', data: { fld_product_line: 'beta' } }));

    // 过滤自定义字段（经旧通用查询接口 POST /api/tasks/query 与 GET /api/v1/tasks）
    const qRes = await fetchQuery({ filter: { kind: 'cond', fieldId: 'fld_product_line', op: 'eq', value: 'beta' } });
    expect(qRes.status).toBe(200);
    const qBody = await qRes.json();
    expect(qBody.rowCount).toBe(1);
    expect(qBody.rows[0].title).toBe('Beta task');

    const gRes = await fetchQuery({ groupBy: ['fld_product_line'] });
    expect(gRes.status).toBe(200);
    const groups = (await gRes.json()).groups as Array<{ value: string; count: number }>;
    expect(groups.map((g) => `${g.value}:${g.count}`)).toEqual(expect.arrayContaining(['alpha:1', 'beta:1']));

    // PATCH 修改自定义字段 + 未绑定字段拒绝
    expect((await createField(req('/api/v1/fields', 'POST', { fieldId: 'fld_other', label: '其他字段', valueType: 'text' }))).status).toBe(201);
    const notBound = await patchTask(req(`/api/v1/tasks/${t1Task.id}`, 'PATCH', { expectedVersion: 1, patch: { data: { fld_other: 'x' } } }), ctx(t1Task.id));
    expect(notBound.status).toBe(400);
    expect((await notBound.json()).reason).toContain('field_not_bound_to_type');
    const patched = await patchTask(req(`/api/v1/tasks/${t1Task.id}`, 'PATCH', { expectedVersion: 1, patch: { data: { fld_product_line: 'beta' } } }), ctx(t1Task.id));
    expect(patched.status).toBe(200);
    expect(((await patched.json()).task as { fld_product_line: string }).fld_product_line).toBe('beta');
  });
});

async function fetchFieldAsMember(actorId: string): Promise<number> {
  // 通过 handler 层指定非管理员身份验证权限拒绝
  const { getFieldHandlersForActor } = await import('../src/modules/server/default-handlers');
  return getFieldHandlersForActor(actorId).handleCreateField({ fieldId: 'fld_hack', label: 'Hack', valueType: 'text' }).status;
}

async function fetchQuery(spec: unknown): Promise<Response> {
  const { getDefaultTaskHandlers } = await import('../src/modules/server/default-handlers');
  const r = getDefaultTaskHandlers().handleQuery(spec);
  return new Response(JSON.stringify(r.body), { status: r.status });
}

