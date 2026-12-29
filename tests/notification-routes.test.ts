import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { GET as listNotifications } from '../src/app/api/v1/notifications/route';
import { PATCH as patchNotification } from '../src/app/api/v1/notifications/[id]/route';
import { POST as readNotifications } from '../src/app/api/v1/notifications/read/route';
import { GET as getPrefs, PUT as putPrefs } from '../src/app/api/v1/notifications/preferences/route';
import { POST as createComment } from '../src/app/api/v1/tasks/[id]/comments/route';
import { GET as shellListNotifications } from '../apps/web-shell/src/app/api/v1/notifications/route';
import { PATCH as shellPatchNotification } from '../apps/web-shell/src/app/api/v1/notifications/[id]/route';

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

describe('/api/v1/notifications 消息中心接口', () => {
  it('通知归属隔离、聚合、稍后处理、批量已读与订阅偏好持久化；web-shell 登录态校验', async () => {
    const admin = 'pactor_demo_session=admin'; // u-1
    // 默认身份 u-demo-1 发表评论提及 u-1
    const c1 = await createComment(req('/api/v1/tasks/seed-1/comments', 'POST', { body: '请 @u-1 看一下这个改动' }), ctx('seed-1'));
    expect(c1.status).toBe(201);

    const list1 = await listNotifications(req('/api/v1/notifications?category=mention', 'GET', undefined, admin));
    expect(list1.status).toBe(200);
    const body1 = await list1.json();
    expect(body1.notifications).toHaveLength(1);
    const nt = body1.notifications[0] as { id: string; recipientId: string; aggregateCount: number; read: boolean };
    expect(nt.recipientId).toBe('u-1');
    expect(nt.read).toBe(false);

    // 再发一次提及 -> 聚合成同一条，aggregateCount = 2
    await createComment(req('/api/v1/tasks/seed-1/comments', 'POST', { body: '@u-1 再补充一条 @u-1' }), ctx('seed-1'));
    const list2 = await (await listNotifications(req('/api/v1/notifications?category=mention', 'GET', undefined, admin))).json();
    expect(list2.notifications).toHaveLength(1);
    expect(list2.notifications[0].aggregateCount).toBe(2);

    // 他人不能看/改 u-1 的通知（u-demo-1 视角无该条，PATCH 返回 404）
    const listOther = await (await listNotifications(req('/api/v1/notifications?includeSnoozed=true'))).json();
    expect((listOther.notifications as Array<{ id: string }>).some((n) => n.id === nt.id)).toBe(false);
    expect((await patchNotification(req(`/api/v1/notifications/${nt.id}`, 'PATCH', { action: 'read' }), ctx(nt.id))).status).toBe(404);

    // 稍后处理 -> 默认列表隐藏，includeSnoozed 可见
    const snoozeRes = await patchNotification(req(`/api/v1/notifications/${nt.id}`, 'PATCH', { action: 'snooze', snoozePreset: '1h' }, admin), ctx(nt.id));
    expect(snoozeRes.status).toBe(200);
    const defaultList = await (await listNotifications(req('/api/v1/notifications', 'GET', undefined, admin))).json();
    expect((defaultList.notifications as Array<{ id: string }>).some((n) => n.id === nt.id)).toBe(false);
    const allList = await (await listNotifications(req('/api/v1/notifications?includeSnoozed=true', 'GET', undefined, admin))).json();
    expect((allList.notifications as Array<{ id: string }>).some((n) => n.id === nt.id)).toBe(true);

    // 批量已读
    const readRes = await readNotifications(req('/api/v1/notifications/read', 'POST', { ids: [nt.id] }, admin));
    expect(readRes.status).toBe(200);
    expect((await readRes.json()).updated).toBe(1);

    // 偏好关闭 mention 后不再收新提及通知（已有计数也不增加）
    expect((await putPrefs(req('/api/v1/notifications/preferences', 'PUT', { preferences: { mention: false } }, admin))).status).toBe(200);
    expect((await (await getPrefs(req('/api/v1/notifications/preferences', 'GET', undefined, admin))).json()).preferences.mention).toBe(false);
    expect((await putPrefs(req('/api/v1/notifications/preferences', 'PUT', { preferences: { badKey: true } }, admin))).status).toBe(400);

    await createComment(req('/api/v1/tasks/seed-1/comments', 'POST', { body: '第三次 @u-1' }), ctx('seed-1'));
    const afterPref = await (await listNotifications(req('/api/v1/notifications?category=mention&includeSnoozed=true', 'GET', undefined, admin))).json();
    expect(afterPref.notifications).toHaveLength(1);
    expect(afterPref.notifications[0].aggregateCount).toBe(2);

    // web-shell 未登录 401，带 cookie 200
    expect((await shellListNotifications(new Request('http://localhost/api/v1/notifications'))).status).toBe(401);
    expect((await shellListNotifications(req('/api/v1/notifications', 'GET', undefined, admin))).status).toBe(200);
    expect((await shellPatchNotification(req(`/api/v1/notifications/${nt.id}`, 'PATCH', { action: 'read' }), ctx(nt.id))).status).toBe(401);
    expect((await shellPatchNotification(req(`/api/v1/notifications/${nt.id}`, 'PATCH', { action: 'read' }, admin), ctx(nt.id))).status).toBe(200);
  });
});
