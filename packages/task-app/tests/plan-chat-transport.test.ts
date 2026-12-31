import { describe, expect, it, vi } from 'vitest';
import type { ChatEvent } from '@pactor-app/chat';

import { createPlanPreviewTransport, type PlanChatResultData } from '../src/frontend/plan-chat';

function sseResponse(frames: Array<Record<string, unknown>>): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const f of frames) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(f)}\n\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
  });
}

const metaResolver = (data: PlanChatResultData) => ({
  projectId: typeof data.scope?.projectId === 'string' ? data.scope.projectId : 'p-default',
  projectName: typeof data.scope?.projectName === 'string' ? data.scope.projectName : '默认项目',
});

describe('计划对话流式 transport', () => {
  it('解析 SSE 思考/工具/正文事件，把 plan.preview 帧转成内联卡片 dsl.complete 消息段', async () => {
    const planData = {
      reply: '已生成预览',
      plan: { title: '任务计划预览', summary: '需求 → 开发 → 测试', items: [{ title: '需求确认', estimateDays: 2, dependsOn: null }] },
      scope: { projectId: 'p1', projectName: 'Alpha' },
    };
    const fetcher = vi.fn(async (_url: string, _init?: RequestInit) => sseResponse([
      { type: 'message.start', messageId: 'plan-stream', role: 'assistant' },
      { type: 'thinking.delta', messageId: 'plan-stream', partId: 'thinking-main', delta: '正在思考' },
      { type: 'tool.start', messageId: 'plan-stream', partId: 't1', name: 'query_scope_tasks', title: '读取任务概况' },
      { type: 'tool.result', messageId: 'plan-stream', partId: 't1', name: 'query_scope_tasks', status: 'success' },
      { type: 'text.delta', messageId: 'plan-stream', partId: 'text-main', delta: '已生成预览', format: 'markdown' },
      { type: 'plan.preview', plan: planData.plan, scope: planData.scope },
      { type: 'message.end', messageId: 'plan-stream' },
    ]));
    const transport = createPlanPreviewTransport({
      fetcher,
      getProjectId: () => 'p1',
      resolveProjectMeta: metaResolver,
      planTestId: 'workspace-plan-preview',
    });

    const events: ChatEvent[] = [];
    for await (const ev of transport.send({
      text: '制定发布计划',
      model: 'plan-deep',
      contexts: [{ id: 't9', label: '回归测试' }],
    })) {
      events.push(ev);
    }

    expect(events.map((e) => e.type)).toEqual([
      'message.start', 'thinking.delta', 'tool.start', 'tool.result', 'text.delta', 'dsl.complete', 'message.end',
    ]);
    const dslEvent = events.find((e) => e.type === 'dsl.complete') as Extract<ChatEvent, { type: 'dsl.complete' }>;
    expect(dslEvent.schema.type).toBe('PlanInlinePreviewCard');
    expect(dslEvent.schema.props).toMatchObject({
      projectId: 'p1',
      projectName: 'Alpha',
      testId: 'workspace-plan-preview',
      items: [{ title: '需求确认', estimateDays: 2, dependsOn: null }],
    });
    const init = fetcher.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(String(init.body))).toMatchObject({
      message: '制定发布计划',
      projectId: 'p1',
      stream: true,
      model: 'plan-deep',
      contexts: [{ id: 't9', label: '回归测试' }],
    });
  });

  it('无 ReadableStream 的 JSON mock fetcher 走回退路径，依次输出正文与内联确认卡 dsl 段', async () => {
    const data: PlanChatResultData = {
      reply: '本地回复',
      plan: { title: '计划', summary: '梳理 → 执行 → 验收', items: [{ title: '梳理需求', estimateDays: 2, dependsOn: null }] },
      scope: { projectId: 'p1', projectName: 'Alpha' },
    };
    const mockRes = { ok: true, status: 200, json: async () => data } as unknown as Response;
    const transport = createPlanPreviewTransport({
      fetcher: async () => mockRes,
      getProjectId: () => 'p1',
      resolveProjectMeta: metaResolver,
      planTestId: 'workspace-plan-preview',
    });

    const types: string[] = [];
    let text = '';
    for await (const ev of transport.send({ text: '梳理发布计划' })) {
      types.push(ev.type);
      if (ev.type === 'text.delta') text += ev.delta;
    }
    expect(types).toEqual(['message.start', 'text.delta', 'dsl.complete', 'message.end']);
    expect(text).toContain('梳理 → 执行 → 验收');
    expect(text).toContain('梳理需求');
  });

  it('用户中止信号触发时不抛出异常，生成器正常结束由 runChatTurn 收尾为 cancelled', async () => {
    const controller = new AbortController();
    const fetcher = vi.fn(async (_url: string, init?: RequestInit) => {
      await new Promise<void>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const e = new DOMException('signal is aborted without reason', 'AbortError');
          reject(e);
        }, { once: true });
      });
      return new Response('{}');
    });
    const transport = createPlanPreviewTransport({
      fetcher,
      getProjectId: () => null,
      resolveProjectMeta: metaResolver,
      planTestId: 'workspace-plan-preview',
    });
    const events: ChatEvent[] = [];
    const consume = (async () => {
      for await (const ev of transport.send({ text: '生成计划' }, { signal: controller.signal })) {
        events.push(ev);
      }
    })();
    controller.abort();
    await expect(consume).resolves.toBeUndefined();
    expect(events).toEqual([]);
  });
});
