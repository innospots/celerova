import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { openTaskDatabase } from '../src/modules/store/sqlite-store';
import { setPrincipalStatus, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { listWorkspaceMembers } from '../src/modules/store/organization-store';
import { GET as rootMembers } from '../src/app/api/v1/members/route';
import { GET as shellMembers } from '../apps/web-shell/src/app/api/v1/members/route';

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

describe('工作空间成员只读接口', () => {
  it('listWorkspaceMembers 只返回本工作空间 active principal', () => {
    const db = openTaskDatabase(':memory:');
    upsertWorkspaceMember(db, { principalId: 'u-disabled', name: 'Disabled', role: 'member' });
    setPrincipalStatus(db, 'u-disabled', 'disabled');
    upsertWorkspaceMember(db, { workspaceId: 'ws-other', principalId: 'u-other-ws', role: 'owner' });

    const members = listWorkspaceMembers(db, 'ws-default');
    const ids = members.map((m) => m.id);
    expect(ids).toContain('u-demo-1');
    expect(ids).toContain('u-1');
    expect(ids).not.toContain('u-disabled');
    expect(ids).not.toContain('u-other-ws');
    expect(members.find((m) => m.id === 'u-1')).toMatchObject({ kind: 'user', role: 'admin' });
    db.close();
  });

  it('根路由无 cookie 按默认 actor 返回 200；web-shell 无 cookie 401、带 admin cookie 200', async () => {
    const rootRes = await rootMembers(new Request('http://localhost/api/v1/members'));
    expect(rootRes.status).toBe(200);
    const rootBody = await rootRes.json();
    expect(rootBody.members.some((m: { id: string }) => m.id === 'u-demo-1')).toBe(true);

    const anonShell = await shellMembers(new Request('http://localhost/api/v1/members'));
    expect(anonShell.status).toBe(401);

    const authShell = await shellMembers(new Request('http://localhost/api/v1/members', { headers: { cookie: 'pactor_demo_session=admin' } }));
    expect(authShell.status).toBe(200);
    const shellBody = await authShell.json();
    expect(shellBody.members.some((m: { id: string; role: string }) => m.id === 'u-1' && m.role === 'admin')).toBe(true);
  });
});
