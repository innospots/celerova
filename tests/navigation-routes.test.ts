import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listNav, POST as pinNav } from '../src/app/api/v1/navigation/route';
import { PATCH as patchNav, DELETE as deleteNav } from '../src/app/api/v1/navigation/[id]/route';
import { GET as dimensionValues } from '../src/app/api/v1/navigation/dimension-values/route';
import { POST as createProject } from '../src/app/api/v1/projects/route';
import { POST as createTask } from '../src/app/api/v1/tasks/route';
import { POST as createMilestone } from '../src/app/api/v1/milestones/route';
import { POST as createSQ } from '../src/app/api/v1/saved-queries/route';
import { DELETE as deleteSQ } from '../src/app/api/v1/saved-queries/[id]/route';
import { GET as shellListNav, POST as shellPinNav } from '../apps/web-shell/src/app/api/v1/navigation/route';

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

describe('Navigation 固定入口与维度值路由', () => {
  it('三类固定幂等、维度单值固定、他人不可改删本人固定、目标删除后 broken 标记', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1

    // 幂等固定同一维度 priority 两次
    const p1 = await pinNav(req('/api/v1/navigation', 'POST', { kind: 'dimension', fieldId: 'priority' }, admin));
    expect(p1.status).toBe(200);
    const nav1 = (await p1.json()).entry as { id: string; title: string };
    expect(nav1.title).toBe('优先级');
    await pinNav(req('/api/v1/navigation', 'POST', { kind: 'dimension', fieldId: 'priority' }, admin));
    const list1 = await (await listNav(req('/api/v1/navigation', 'GET', undefined, admin))).json();
    expect(list1.entries).toHaveLength(1);

    // 固定单值节点 priority=high 自定义标题
    const pv = await pinNav(req('/api/v1/navigation', 'POST', { kind: 'dimension', fieldId: 'priority', value: 'high', title: '高优直达' }, admin));
    expect(pv.status).toBe(200);
    expect((await pv.json()).entry.value).toBe('high');

    // 固定里程碑并解析标题
    const ms = (await (await createMilestone(req('/api/v1/milestones', 'POST', { title: '里程碑导航项' }, admin))).json()).milestone as { id: string };
    await pinNav(req('/api/v1/navigation', 'POST', { kind: 'milestone', refId: ms.id }, admin));
    let entries = (await (await listNav(req('/api/v1/navigation', 'GET', undefined, admin))).json()).entries as Array<{ kind: string; resolvedLabel: string; broken: boolean; id: string }>;
    const msEntry = entries.find((e) => e.kind === 'milestone')!;
    expect(msEntry.resolvedLabel).toBe('里程碑导航项');
    expect(msEntry.broken).toBe(false);

    // A 建 team 查询，B(u-demo-1 默认根身份) 固定它 -> A 删除查询后 B 的固定项保留但 broken=true
    const sqA = (await (await createSQ(req('/api/v1/saved-queries', 'POST', { name: 'A的团队查询', share: 'team' }, admin))).json()).savedQuery as { id: string; version: number };
    await pinNav(req('/api/v1/navigation', 'POST', { kind: 'savedQuery', refId: sqA.id }));
    await deleteSQ(req(`/api/v1/saved-queries/${sqA.id}`, 'DELETE', { expectedVersion: 1 }, admin), ctx(sqA.id));

    // B 的视角
    const bList = await (await listNav(req('/api/v1/navigation', 'GET'))).json();
    const bSqNav = bList.entries.find((e: { kind: string }) => e.kind === 'savedQuery');
    expect(bSqNav).toBeTruthy();
    expect(bSqNav.broken).toBe(true);

    // B 自己取消固定 -> 200；u-1 不能删除 B 的固定项 -> 404
    expect((await deleteNav(req(`/api/v1/navigation/${bSqNav.id}`, 'DELETE', { expectedVersion: bSqNav.version }, admin), ctx(bSqNav.id))).status).toBe(404);
    expect((await deleteNav(req(`/api/v1/navigation/${bSqNav.id}`, 'DELETE', { expectedVersion: bSqNav.version }), ctx(bSqNav.id))).status).toBe(200);

    // PATCH 更新标题与排序
    const navListAfter = await (await listNav(req('/api/v1/navigation', 'GET', undefined, admin))).json();
    const firstEntry = navListAfter.entries[0] as { id: string; version: number };
    const upd = await patchNav(req(`/api/v1/navigation/${firstEntry.id}`, 'PATCH', { title: '新导航名', sortOrder: 99, expectedVersion: firstEntry.version }, admin), ctx(firstEntry.id));
    expect(upd.status).toBe(200);
    expect((await upd.json()).entry.title).toBe('新导航名');

    // 非法维度字段拒绝 400；他人 personal 查询不可 pin（404 或 400）
    expect((await pinNav(req('/api/v1/navigation', 'POST', { kind: 'dimension', fieldId: 'no_such_field' }, admin))).status).toBe(400);
    const privQ = (await (await createSQ(req('/api/v1/saved-queries', 'POST', { name: 'B的个人查询' }))).json()).savedQuery as { id: string };
    expect((await pinNav(req('/api/v1/navigation', 'POST', { kind: 'savedQuery', refId: privQ.id }, admin))).status).toBe(404);

    void entries;
  });

  it('维度值计数按当前用户可见项目计算；labelIds 维度也可用；web-shell 登录校验', async () => {
    const admin = 'pactor_demo_session=admin';
    // u-1 在私有项目放一个 high 优先级任务；默认项目有种子 high 任务（seed-1 等）
    const pPriv = (await (await createProject(req('/api/v1/projects', 'POST', { name: '私密维度项目', visibility: 'private' }, admin))).json()).project as { id: string };
    await createTask(req('/api/v1/tasks', 'POST', { title: '私密高优', projectId: pPriv.id, priority: 'high' }, admin));

    // 默认根身份 u-demo-1（不是 pPriv 成员）维度计数不含私密项目
    const dvDemo = await dimensionValues(req('/api/v1/navigation/dimension-values?fieldId=priority'));
    expect(dvDemo.status).toBe(200);
    const demoGroups = (await dvDemo.json()).groups as Array<{ key: string; count: number }>;
    const highCountDemo = demoGroups.find((g) => g.key === 'high')?.count ?? 0;

    const dvU1 = await dimensionValues(req('/api/v1/navigation/dimension-values?fieldId=priority', 'GET', undefined, admin));
    const u1Groups = (await dvU1.json()).groups as Array<{ key: string; count: number }>;
    const highCountU1 = u1Groups.find((g) => g.key === 'high')?.count ?? 0;
    expect(highCountU1).toBe(highCountDemo + 1); // u-1 比 u-demo-1 多看一个私密 high 任务

    // labelIds 维度
    const dvLabel = await dimensionValues(req('/api/v1/navigation/dimension-values?fieldId=labelIds'));
    expect(dvLabel.status).toBe(200);

    // 不可分组字段（如 description 不在 group context）-> 400
    expect((await dimensionValues(req('/api/v1/navigation/dimension-values?fieldId=description'))).status).toBe(400);

    // web-shell 鉴权
    expect((await shellListNav(new Request('http://localhost/api/v1/navigation'))).status).toBe(401);
    expect((await shellPinNav(req('/api/v1/navigation', 'POST', { kind: 'dimension', fieldId: 'priority' }, admin))).status).toBe(200);
  });
});
