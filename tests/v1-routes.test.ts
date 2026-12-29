import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listProjects, POST as createProject } from '../src/app/api/v1/projects/route';
import { GET as getProject, PATCH as patchProject } from '../src/app/api/v1/projects/[id]/route';
import { POST as addProjectMember } from '../src/app/api/v1/projects/[id]/members/route';
import { GET as listTasks, POST as createTask } from '../src/app/api/v1/tasks/route';
import { GET as getTask, PATCH as patchTask, DELETE as archiveTask } from '../src/app/api/v1/tasks/[id]/route';
import { POST as legacyCommand } from '../src/app/api/tasks/commands/route';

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

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('/api/v1 项目与任务 REST 路由', () => {
  it('项目 CRUD、成员授权与任务创建幂等 / PATCH 版本冲突 / 软归档闭环', async () => {
    const pRes = await createProject(req('/api/v1/projects', 'POST', { name: 'Route Alpha' }));
    expect(pRes.status).toBe(201);
    const project = (await pRes.json()).project as { id: string; version: number; visibility: string };
    expect(project.visibility).toBe('private');

    expect((await createProject(req('/api/v1/projects', 'POST', { name: '  ' }))).status).toBe(400);

    const listP = await listProjects(req('/api/v1/projects'));
    expect(listP.status).toBe(200);
    expect(((await listP.json()).projects as Array<{ id: string }>).some((p) => p.id === project.id)).toBe(true);

    const getP = await getProject(req(`/api/v1/projects/${project.id}`), ctx(project.id));
    expect(getP.status).toBe(200);
    expect((await getProject(req('/api/v1/projects/missing'), ctx('missing'))).status).toBe(404);

    const patchP = await patchProject(req(`/api/v1/projects/${project.id}`, 'PATCH', { name: 'Route Alpha 2', expectedVersion: 1 }), ctx(project.id));
    expect(patchP.status).toBe(200);
    expect(((await patchP.json()).project as { version: number }).version).toBe(2);
    expect((await patchProject(req(`/api/v1/projects/${project.id}`, 'PATCH', { name: 'stale', expectedVersion: 1 }), ctx(project.id))).status).toBe(409);

    const addM = await addProjectMember(req(`/api/v1/projects/${project.id}/members`, 'POST', { principalId: 'u-other', role: 'viewer' }), ctx(project.id));
    expect(addM.status).toBe(200);
    expect((await addProjectMember(req(`/api/v1/projects/${project.id}/members`, 'POST', { principalId: 'u-other', role: 'superuser' }), ctx(project.id))).status).toBe(400);

    const createBody = { title: 'API task', projectId: project.id, idempotencyKey: 'route-idem-1' };
    const t1Res = await createTask(req('/api/v1/tasks', 'POST', createBody));
    expect(t1Res.status).toBe(201);
    const task = (await t1Res.json()).task as { id: string; version: number; title: string };
    expect(task.version).toBe(1);

    const tReplay = await createTask(req('/api/v1/tasks', 'POST', createBody));
    expect(tReplay.status).toBe(200);
    expect(((await tReplay.json()).task as { id: string }).id).toBe(task.id);

    const listT = await listTasks(req(`/api/v1/tasks?projectId=${encodeURIComponent(project.id)}&limit=10`));
    expect(listT.status).toBe(200);
    expect((await listT.json()).rowCount).toBe(1);

    expect((await getTask(req(`/api/v1/tasks/${task.id}`), ctx(task.id))).status).toBe(200);
    expect((await getTask(req('/api/v1/tasks/missing-task'), ctx('missing-task'))).status).toBe(404);

    expect((await patchTask(req(`/api/v1/tasks/${task.id}`, 'PATCH', { title: 'NoVersion' }), ctx(task.id))).status).toBe(400);
    const patched = await patchTask(req(`/api/v1/tasks/${task.id}`, 'PATCH', { title: 'Patched title', priority: 'high', expectedVersion: 1 }), ctx(task.id));
    expect(patched.status).toBe(200);
    expect(((await patched.json()).task as { version: number }).version).toBe(2);
    expect((await patchTask(req(`/api/v1/tasks/${task.id}`, 'PATCH', { title: 'Stale', expectedVersion: 1 }), ctx(task.id))).status).toBe(409);

    const legacyMove = await legacyCommand(req('/api/tasks/commands', 'POST', { type: 'task.move', itemId: task.id, targetColumnKey: 'active', expectedVersion: 2 }));
    expect(legacyMove.status).toBe(200);

    const archived = await archiveTask(req(`/api/v1/tasks/${task.id}`, 'DELETE', { expectedVersion: 3 }), ctx(task.id));
    expect(archived.status).toBe(200);
    expect((await getTask(req(`/api/v1/tasks/${task.id}`), ctx(task.id))).status).toBe(404);
    const afterList = await listTasks(req(`/api/v1/tasks?projectId=${encodeURIComponent(project.id)}`));
    expect((await afterList.json()).rowCount).toBe(0);
  });
});
