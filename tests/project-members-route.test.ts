import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as rootListProjects } from '../src/app/api/v1/projects/route';
import { GET as rootProjectMembers } from '../src/app/api/v1/projects/[id]/members/route';
import { GET as shellProjectMembers } from '../apps/web-shell/src/app/api/v1/projects/[id]/members/route';
import { openTaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, listProjectMembers, setProjectMember, upsertWorkspaceMember } from '../src/modules/store/organization-store';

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

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('项目成员只读接口', () => {
  it('listProjectMembers 返回项目成员与角色，不混入其他项目成员', () => {
    const db = openTaskDatabase(':memory:');
    upsertWorkspaceMember(db, { principalId: 'u-pm', name: '成员乙', role: 'member' });
    const p1 = createProjectRecord(db, { workspaceId: 'ws-default', name: '项目甲', ownerId: 'u-1', actorId: 'u-1' });
    const p2 = createProjectRecord(db, { workspaceId: 'ws-default', name: '项目乙', ownerId: 'u-1', actorId: 'u-1' });
    setProjectMember(db, { projectId: p1.id, principalId: 'u-pm', role: 'viewer' });

    const members = listProjectMembers(db, p1.id);
    expect(members).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'u-1', role: 'admin' }),
        expect.objectContaining({ id: 'u-pm', role: 'viewer' }),
      ]),
    );
    expect(members.length).toBe(2);
    expect(listProjectMembers(db, p2.id).map((m) => m.id)).toEqual(['u-1']);
    db.close();
  });

  it('根路由与 web-shell 路由支持 GET 项目成员，校验权限与 404', async () => {
    const listRes = await rootListProjects(new Request('http://localhost/api/v1/projects'));
    expect(listRes.status).toBe(200);
    const listBody = (await listRes.json()) as { projects: Array<{ id: string }> };
    const projectId = listBody.projects[0]!.id;

    const rootRes = await rootProjectMembers(
      new Request(`http://localhost/api/v1/projects/${projectId}/members`),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(rootRes.status).toBe(200);
    const rootBody = (await rootRes.json()) as { members: Array<{ id: string; role: string }> };
    expect(Array.isArray(rootBody.members)).toBe(true);
    expect(rootBody.members.length).toBeGreaterThanOrEqual(1);

    const anonShell = await shellProjectMembers(
      new Request(`http://localhost/api/v1/projects/${projectId}/members`),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(anonShell.status).toBe(401);

    const authShell = await shellProjectMembers(
      new Request(`http://localhost/api/v1/projects/${projectId}/members`, {
        headers: { cookie: 'pactor_demo_session=admin' },
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(authShell.status).toBe(200);
    const authBody = (await authShell.json()) as { members: Array<{ id: string; name: string; role: string }> };
    expect(authBody.members.every((m) => Boolean(m.id && m.role))).toBe(true);

    const missingRes = await rootProjectMembers(
      new Request('http://localhost/api/v1/projects/proj-missing/members'),
      { params: Promise.resolve({ id: 'proj-missing' }) },
    );
    expect(missingRes.status).toBe(404);
  });
});
