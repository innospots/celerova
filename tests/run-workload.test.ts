import { afterEach, describe, expect, it } from 'vitest';

import { openTaskDatabase, seedTaskRow, type TaskDatabase } from '../src/modules/store/sqlite-store';
import { createProjectRecord, listVisibleProjects, upsertWorkspaceMember } from '../src/modules/store/organization-store';
import { createAgentProfile } from '../src/modules/store/agent-profile-store';
import { claimRun, createRun, getAgentWorkload, reportRunStatus } from '../src/modules/store/run-store';
import { GET as rootGetRuns } from '../src/app/api/v1/runs/route';
import { GET as shellGetRuns } from '../apps/web-shell/src/app/api/v1/runs/route';

const openDbs: TaskDatabase[] = [];
const T0 = '2026-12-29T10:00:00.000Z';
const at = (sec: number) => new Date(Date.parse(T0) + sec * 1000).toISOString();

afterEach(() => {
  while (openDbs.length) openDbs.pop()!.close();
  const gs = globalThis as unknown as {
    __celerovaTaskDb?: { close(): void };
    __celerovaTaskHandlers?: unknown;
    __celerovaProjectHandlers?: unknown;
  };
  gs.__celerovaTaskDb?.close();
  delete gs.__celerovaTaskDb;
  delete gs.__celerovaTaskHandlers;
  delete gs.__celerovaProjectHandlers;
  delete process.env.TASK_DB_PATH;
});

describe('Agent 工作负载聚合查询', () => {
  it('聚合运行中/排队/等待/失联指标与 Bot 负载，读取前 sweep 过期运行租约为 lost', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    for (const id of ['w-1', 'w-2', 'w-3']) {
      seedTaskRow(db, { id, title: `任务-${id}`, statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
    }
    const pa = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: 'Bot A', projectIds: ['proj-default'] });
    const pb = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: 'Bot B', projectIds: ['proj-default'] });

    // pa: w-1 running (TTL 600, 有效), w-2 queued
    const r1 = createRun(db, { taskId: 'w-1', actorId: 'u-1', profileId: pa.id as string, nowIso: T0 });
    const c1 = claimRun(db, { runId: r1.id, actorId: 'u-1', leaseTtlSeconds: 600, nowIso: T0 });
    createRun(db, { taskId: 'w-2', actorId: 'u-1', profileId: pa.id as string, nowIso: T0 });

    // pb: w-3 waiting_input（先 claim 长租约再汇报）
    const r3 = createRun(db, { taskId: 'w-3', actorId: 'u-1', profileId: pb.id as string, nowIso: T0 });
    const c3 = claimRun(db, { runId: r3.id, actorId: 'u-1', leaseTtlSeconds: 600, nowIso: T0 });
    reportRunStatus(db, { runId: r3.id, actorId: 'u-1', leaseToken: c3.leaseToken, status: 'waiting_input', message: '等参数', nowIso: at(2) });

    // 额外造一个会很快过期的 running：另开任务 + 新 profile Bot C（否则 w-1 已占 active 槽）
    seedTaskRow(db, { id: 'w-4', title: '会失联的任务', statusId: 'todo', statusCategory: 'todo', assigneeId: 'u-demo-1', ownerId: 'u-demo-1' });
    const pc = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', name: 'Bot C', projectIds: ['proj-default'] });
    const r4 = createRun(db, { taskId: 'w-4', actorId: 'u-1', profileId: pc.id as string, nowIso: T0 });
    claimRun(db, { runId: r4.id, actorId: 'u-1', leaseTtlSeconds: 10, nowIso: T0 });
    void c1;

    const wl = getAgentWorkload(db, { workspaceId: 'ws-default', actorId: 'u-1', view: 'active', nowIso: at(60) });
    // w-1 running、w-2 queued、w-3 waiting_input 活跃；w-4 已被 sweep 为 lost（不算 active）
    expect(wl.summary.runningCount).toBe(1);
    expect(wl.summary.queuedCount).toBe(1);
    expect(wl.summary.waitingCount).toBe(1);
    expect(wl.summary.activeCount).toBe(3);
    expect(wl.summary.lostCount).toBe(1);
    expect(wl.runs.every((r) => r.status !== 'lost')).toBe(true);
    expect(wl.runs.find((r) => r.id === r4.id)).toBeUndefined();
    expect(wl.runs.find((r) => r.taskTitle === '任务-w-1')).toBeTruthy();

    const bLoadA = wl.botLoad.find((b) => b.profileId === pa.id)!;
    expect(bLoadA.activeCount).toBe(2);
    expect(bLoadA.runningCount).toBe(1);
    expect(bLoadA.queuedCount).toBe(1);

    // view 过滤不影响 summary
    const exc = getAgentWorkload(db, { workspaceId: 'ws-default', actorId: 'u-1', view: 'exception', nowIso: at(61) });
    expect(exc.runs).toHaveLength(1);
    expect(exc.runs[0]?.id).toBe(r4.id);
    expect(exc.runs[0]?.status).toBe('lost');
    expect(exc.summary.runningCount).toBe(1);
    expect(exc.summary.activeCount).toBe(3);
    expect(exc.runs.every((r) => !('leaseToken' in r))).toBe(true);
  });

  it('私有项目隔离：其他 workspace 成员不会从聚合接口看到不可见任务的标题或 Run', () => {
    const db = openTaskDatabase(':memory:');
    openDbs.push(db);
    const secret = createProjectRecord(db, { workspaceId: 'ws-default', name: '机密项目', ownerId: 'u-1', visibility: 'private', actorId: 'u-1' });
    seedTaskRow(db, { id: 'sec-t', title: '绝密标题XYZ', statusId: 'todo', statusCategory: 'todo', projectId: secret.id, ownerId: 'u-1', assigneeId: 'u-1' });
    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'bot-sec', kind: 'bot', role: 'member' });
    const pSec = createAgentProfile(db, { workspaceId: 'ws-default', actorId: 'u-1', principalId: 'bot-sec', projectIds: [secret.id] });
    const r = createRun(db, { taskId: 'sec-t', actorId: 'u-1', profileId: pSec.id as string });
    claimRun(db, { runId: r.id, actorId: 'u-1' });

    upsertWorkspaceMember(db, { workspaceId: 'ws-default', principalId: 'u-out', kind: 'user', role: 'member' });
    const visibleIds = listVisibleProjects(db, 'ws-default', 'u-out').map((p) => p.id);
    const wlOut = getAgentWorkload(db, { workspaceId: 'ws-default', actorId: 'u-out', view: 'all' });
    expect(wlOut.runs.some((x) => x.projectId === secret.id)).toBe(false);
    expect(wlOut.runs.every((x) => visibleIds.includes(x.projectId))).toBe(true);
    expect(JSON.stringify(wlOut)).not.toContain('绝密标题XYZ');

    const wlOwner = getAgentWorkload(db, { workspaceId: 'ws-default', actorId: 'u-1', view: 'all' });
    expect(wlOwner.runs.some((x) => x.taskTitle === '绝密标题XYZ')).toBe(true);
  });

  it('GET /api/v1/runs 根与 shell 路由返回负载结构，非法 view 400，shell 未登录 401', async () => {
    process.env.TASK_DB_PATH = ':memory:';
    const cookie = 'pactor_demo_session=admin';
    const res = await rootGetRuns(new Request('http://localhost/api/v1/runs?view=active', { headers: { cookie } }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.runs)).toBe(true);
    expect(body.summary).toHaveProperty('runningCount');
    expect(Array.isArray(body.botLoad)).toBe(true);

    const bad = await rootGetRuns(new Request('http://localhost/api/v1/runs?view=bogus', { headers: { cookie } }));
    expect(bad.status).toBe(400);

    expect((await shellGetRuns(new Request('http://localhost/api/v1/runs'))).status).toBe(401);
    const shellOk = await shellGetRuns(new Request('http://localhost/api/v1/runs?view=all', { headers: { cookie } }));
    expect(shellOk.status).toBe(200);
  });
});
