import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listMilestones, POST as createMilestone } from '../src/app/api/v1/milestones/route';
import { GET as getMilestone, PATCH as patchMilestone, DELETE as archiveMilestone } from '../src/app/api/v1/milestones/[id]/route';
import { GET as listMilestoneTasks, POST as addMilestoneTasks } from '../src/app/api/v1/milestones/[id]/tasks/route';
import { PATCH as updateMilestoneTask, DELETE as removeMilestoneTask } from '../src/app/api/v1/milestones/[id]/tasks/[taskId]/route';
import { GET as getTaskById } from '../src/app/api/v1/tasks/[id]/route';
import { POST as moveCommand } from '../src/app/api/tasks/commands/route';
import { GET as shellListMilestones } from '../apps/web-shell/src/app/api/v1/milestones/route';
import { GET as shellGetMilestone } from '../apps/web-shell/src/app/api/v1/milestones/[id]/route';
import { POST as shellCreateMilestone } from '../apps/web-shell/src/app/api/v1/milestones/route';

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
const mctx = (id: string, taskId: string) => ({ params: Promise.resolve({ id, taskId }) });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('里程碑 REST API（根路由与 web-shell 镜像）', () => {
  it('创建归集、汇总完成率、快速建任务、主归属、移出不删任务、达成与锁定/重开闭环', async () => {
    const admin = 'pactor_demo_session=admin';
    const created = await createMilestone(req('/api/v1/milestones', 'POST', {
      title: 'V1.1 发布', targetDay: '2027-01-30', taskIds: [],
    }, admin));
    expect(created.status).toBe(201);
    interface MilestoneTestShape {
      id: string;
      version: number;
      lifecycle: string;
      acceptanceVersion?: number;
      acceptanceSnapshot?: unknown;
      summary: { completionRate: number | null; completedCount?: number };
    }
    let ms = (await created.json()).milestone as MilestoneTestShape;
    expect(ms.lifecycle).toBe('not_started');
    expect(ms.summary.completionRate).toBeNull();

    // 快建两个任务并归集
    const quick = await addMilestoneTasks(req(`/api/v1/milestones/${ms.id}/tasks`, 'POST', {
      expectedVersion: ms.version,
      newTasks: [{ title: '里程碑内任务 A' }, { title: '里程碑内任务 B' }],
      primary: true,
    }, admin), ctx(ms.id));
    expect(quick.status).toBe(200);
    const quickBody = await quick.json();
    ms = quickBody.milestone;
    expect(ms.lifecycle).toBe('active');
    expect(quickBody.linkedTaskIds).toHaveLength(2);
    const [taskA, taskB] = quickBody.linkedTaskIds as string[];

    // 已完成里程碑里再加任务（新建里程碑走已达成锁定测试在后面）
    const listed = await listMilestoneTasks(req(`/api/v1/milestones/${ms.id}/tasks`), ctx(ms.id));
    expect(listed.status).toBe(200);
    const listBody = await listed.json();
    expect(listBody.rowCount).toBe(2);
    expect(listBody.rows[0].milestoneLink).toMatchObject({ relationRole: 'primary', required: true, exempted: false });

    // 完成 A（scheme-task todo -> active -> review -> done）
    expect((await moveCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: taskA, targetColumnKey: 'active', expectedVersion: 1 }))).status).toBe(200);
    expect((await moveCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: taskA, targetColumnKey: 'review', expectedVersion: 2 }))).status).toBe(200);
    expect((await moveCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: taskA, targetColumnKey: 'done', expectedVersion: 3 }))).status).toBe(200);

    const afterMoveDetail = await getMilestone(req(`/api/v1/milestones/${ms.id}`), ctx(ms.id));
    ms = (await afterMoveDetail.json()).milestone;
    expect(ms.summary.completedCount).toBe(1);
    expect(ms.summary.completionRate).toBe(0.5);

    // 按类别过滤成员列表
    const doneList = await listMilestoneTasks(req(`/api/v1/milestones/${ms.id}/tasks?category=done`), ctx(ms.id));
    expect(((await doneList.json()).rows as unknown[])).toHaveLength(1);

    // 移出 B：只解绑不删除任务
    const removeRes = await removeMilestoneTask(req(`/api/v1/milestones/${ms.id}/tasks/${taskB}`, 'DELETE', { expectedVersion: ms.version }), mctx(ms.id, taskB));
    expect(removeRes.status).toBe(200);
    const removeBody = await removeRes.json();
    ms = removeBody.milestone;
    const getTaskB = await (await getTaskById(req(`/api/v1/tasks/${taskB}`), ctx(taskB))).json();
    expect(getTaskB.task.id).toBe(taskB);

    // 再加回 B 并完成 B，然后达成 -> 锁定 -> 重开
    const reAdd = await addMilestoneTasks(req(`/api/v1/milestones/${ms.id}/tasks`, 'POST', { expectedVersion: ms.version, taskIds: [taskB] }), ctx(ms.id));
    expect(reAdd.status).toBe(200); // 根路由无 cookie 默认 u-demo-1 也可写默认项目
    ms = (await reAdd.json()).milestone;
    await moveCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: taskB, targetColumnKey: 'active', expectedVersion: 1 }));
    await moveCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: taskB, targetColumnKey: 'review', expectedVersion: 2 }));
    await moveCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: taskB, targetColumnKey: 'done', expectedVersion: 3 }));

    const achieve = await patchMilestone(req(`/api/v1/milestones/${ms.id}`, 'PATCH', { expectedVersion: ms.version, lifecycle: 'achieved' }), ctx(ms.id));
    expect(achieve.status).toBe(200);
    ms = (await achieve.json()).milestone;
    expect(ms.acceptanceSnapshot).toBeTruthy();

    expect((await addMilestoneTasks(req(`/api/v1/milestones/${ms.id}/tasks`, 'POST', { expectedVersion: ms.version, taskIds: [taskA] }), ctx(ms.id))).status).toBe(422);

    const reopen = await patchMilestone(req(`/api/v1/milestones/${ms.id}`, 'PATCH', { expectedVersion: ms.version, lifecycle: 'active' }), ctx(ms.id));
    expect(reopen.status).toBe(200);
    ms = (await reopen.json()).milestone;
    expect(ms.acceptanceVersion).toBe(2);

    // 关联属性 PATCH（改非必需）在活跃里程碑可用
    const linkPatch = await updateMilestoneTask(req(`/api/v1/milestones/${ms.id}/tasks/${taskA}`, 'PATCH', { expectedVersion: ms.version, required: false }), mctx(ms.id, taskA));
    expect(linkPatch.status).toBe(200);
    ms = (await linkPatch.json()).milestone;

    // 归档里程碑（列表默认不返回）
    const arch = await archiveMilestone(req(`/api/v1/milestones/${ms.id}`, 'DELETE', { expectedVersion: ms.version }), ctx(ms.id));
    expect(arch.status).toBe(200);
    const afterList = await listMilestones(req('/api/v1/milestones'));
    expect(((await afterList.json()).milestones as Array<{ id: string }>).some((m) => m.id === ms.id)).toBe(false);
  });

  it('权限与错误：版本错误码映射与 web-shell 登录态校验', async () => {
    const admin = 'pactor_demo_session=admin';
    expect((await shellListMilestones(new Request('http://localhost/api/v1/milestones'))).status).toBe(401);
    expect((await shellGetMilestone(new Request('http://localhost/api/v1/milestones/nope'), ctx('nope'))).status).toBe(401);

    const shellCreated = await shellCreateMilestone(new Request('http://localhost/api/v1/milestones', {
      method: 'POST', headers: { 'Content-Type': 'application/json', cookie: admin },
      body: JSON.stringify({ title: 'Shell MS', projectId: 'proj-default' }),
    }));
    expect(shellCreated.status).toBe(201);
    const shellMs = (await shellCreated.json()).milestone as { id: string; version: number };
    expect((await shellGetMilestone(new Request('http://localhost/api/v1/milestones/' + shellMs.id, { headers: { cookie: admin } }), ctx(shellMs.id))).status).toBe(200);

    // 不存在的里程碑 404
    expect((await getMilestone(req('/api/v1/milestones/ms_missing'), ctx('ms_missing'))).status).toBe(404);
    // 缺 expectedVersion 400，陈旧版本 409
    expect((await patchMilestone(req(`/api/v1/milestones/${shellMs.id}`, 'PATCH', { title: 'X' }), ctx(shellMs.id))).status).toBe(400);
    expect((await patchMilestone(req(`/api/v1/milestones/${shellMs.id}`, 'PATCH', { title: 'X', expectedVersion: 99 }), ctx(shellMs.id))).status).toBe(409);
  });
});
