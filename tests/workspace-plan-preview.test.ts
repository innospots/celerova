import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { POST as rootPreview } from '../src/app/api/v1/workspace/plan-preview/route';
import { POST as shellPreview } from '../apps/web-shell/src/app/api/v1/workspace/plan-preview/route';
import { getDefaultTaskDatabase, getWorkspacePlanHandlersForActor } from '../src/modules/server/default-handlers';
import { generateWorkspacePlanPreview } from '../src/modules/store/workspace-plan-store';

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

const post = (body: unknown, cookie?: string) =>
  new Request('http://localhost/api/v1/workspace/plan-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  resetGlobals();
  process.env.TASK_DB_PATH = ':memory:';
});

afterEach(() => {
  resetGlobals();
  delete process.env.TASK_DB_PATH;
});

describe('工作台 AI 计划预览接口（纯预览无副作用）', () => {
  it('发布计划生成需求/开发/测试三步预览，且完全不写任务表', () => {
    const db = getDefaultTaskDatabase();
    const beforeCount = (db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c;
    const beforeRows = db.prepare('SELECT id, title, version FROM task ORDER BY id').all();

    const res = generateWorkspacePlanPreview(db, {
      workspaceId: 'ws-default', actorId: 'u-1', message: '创建发布计划', projectId: 'proj-default',
    });
    expect(res.plan.items).toHaveLength(3);
    expect(res.plan.summary).toBe('需求 → 开发 → 测试');
    expect(res.plan.items[0]?.title).toContain('需求');
    expect(res.plan.items[2]?.title).toContain('测试');
    expect(res.plan.items[1]?.dependsOn).toBe(0);
    expect(res.scope.projectName).toBeTruthy();
    expect(res.reply).toContain('确认');

    expect((db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c).toBe(beforeCount);
    expect(db.prepare('SELECT id, title, version FROM task ORDER BY id').all()).toEqual(beforeRows);
  });

  it('分隔符输入拆分为多任务；默认无 projectId 时返回全部工作空间 scope 与默认项目 id', () => {
    const db = getDefaultTaskDatabase();
    const r = generateWorkspacePlanPreview(db, { workspaceId: 'ws-default', actorId: 'u-1', message: '写接口文档，联调鉴权、补测试' });
    expect(r.plan.items.map((i) => i.title)).toEqual(['写接口文档', '联调鉴权', '补测试']);
    expect(r.scope.projectId).toBeNull();
    expect(r.scope.projectName).toBe('全部工作空间');
    expect(r.scope.defaultProjectId).toBeTruthy();
  });

  it('handler 与双端路由鉴权、参数与项目可见性映射正确', async () => {
    const admin = 'pactor_demo_session=admin';
    expect((await shellPreview(post({ message: '发布计划' }))).status).toBe(401);
    expect((await shellPreview(post({ message: '发布计划' }, admin))).status).toBe(200);

    const rootRes = await rootPreview(post({ message: '整理季度复盘', projectId: 'proj-default' }, admin));
    expect(rootRes.status).toBe(200);
    const body = await rootRes.json();
    expect(body.plan.items.length).toBeGreaterThanOrEqual(2);
    expect(body.scope.projectId).toBe('proj-default');

    expect((await rootPreview(post({ message: '   ' }, admin))).status).toBe(400);
    expect((await rootPreview(post({ message: '测试', projectId: 'no-such-project' }, admin))).status).toBe(404);

    const h = getWorkspacePlanHandlersForActor('u-1').handlePlanPreview({ message: '联调' });
    expect(h.status).toBe(200);
  });

  it('stream=true 返回 SSE 流式思考、工具轨迹、正文分片与计划预览帧，且不写任务表', async () => {
    const db = getDefaultTaskDatabase();
    const beforeCount = (db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c;
    const admin = 'pactor_demo_session=admin';

    const res = await shellPreview(post({
      message: '创建发布计划',
      projectId: 'proj-default',
      stream: true,
      model: 'plan-deep',
      contexts: [{ id: 't1', label: '回归测试' }],
    }, admin));

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(res.body).toBeTruthy();

    const raw = await res.text();
    const frames = raw
      .split('\n')
      .filter((line) => line.startsWith('data:'))
      .map((line) => JSON.parse(line.slice(5).trim()) as Record<string, unknown>);
    const types = frames.map((f) => f.type);
    expect(types[0]).toBe('message.start');
    expect(types[types.length - 1]).toBe('message.end');
    expect(types).toContain('thinking.delta');
    expect(types).toContain('tool.start');
    expect(types).toContain('tool.result');
    expect(types).toContain('plan.preview');

    const thinking = frames.filter((f) => f.type === 'thinking.delta').map((f) => String(f.delta)).join('');
    expect(thinking).toContain('深度推演');
    expect(thinking).toContain('回归测试');

    const text = frames.filter((f) => f.type === 'text.delta').map((f) => String(f.delta)).join('');
    expect(text).toContain('需求 → 开发 → 测试');
    expect(text).toContain('预览确认前不会改动中间工作区');

    const planFrame = frames.find((f) => f.type === 'plan.preview') as { plan: { items: unknown[] } };
    expect(planFrame.plan.items).toHaveLength(3);

    expect((db.prepare('SELECT COUNT(*) AS c FROM task').get() as { c: number }).c).toBe(beforeCount);

    const unauth = await shellPreview(post({ message: '发布计划', stream: true }));
    expect(unauth.status).toBe(401);
    expect(unauth.headers.get('content-type')).toContain('application/json');

    const rootRes = await rootPreview(post({ message: '创建发布计划', projectId: 'proj-default', stream: true }, admin));
    expect(rootRes.status).toBe(200);
    expect(rootRes.headers.get('content-type')).toContain('text/event-stream');
    const rootRaw = await rootRes.text();
    expect(rootRaw).toContain('plan.preview');
  });
});
