import type { DslNode } from '@pactor-app/core';
import type { ChatContextSource, ChatEvent, ChatInput, ChatModelOption, ChatTransport } from '@pactor-app/chat';

import { apiPath } from '../api/contract-path'
import type { FieldsFetcher } from './field-dictionary-utils'

export interface PlanChatItem {
  title: string;
  estimateDays: number;
  dependsOn: number | null;
}

export interface PlanChatResultData {
  reply?: unknown;
  plan?: {
    title?: string;
    summary?: string;
    items?: PlanChatItem[];
  };
  scope?: {
    projectId?: unknown;
    projectName?: unknown;
    defaultProjectId?: unknown;
  };
}

export const PLAN_CHAT_MODELS: ChatModelOption[] = [
  {
    value: 'plan-standard',
    label: '标准拆解',
    icon: 'sparkles',
    description: '均衡速度，快速生成阶段计划草稿',
    recommended: true,
  },
  {
    value: 'plan-deep',
    label: '深度推演',
    icon: 'git-branch',
    description: '展开思考过程与依赖、风险检查',
    capabilities: ['reasoning'],
  },
];

export function buildPlanMarkdown(data: PlanChatResultData): string {
  const blocks: string[] = [];
  if (data.reply) blocks.push(String(data.reply));
  const plan = data.plan;
  if (plan && Array.isArray(plan.items)) {
    if (plan.summary) blocks.push(String(plan.summary));
    blocks.push(
      plan.items
        .map((it, idx) => `${idx + 1}. ${it.title}（预计 ${it.estimateDays} 天 · ${it.dependsOn === null ? '无依赖' : '依赖上一步'}）`)
        .join('\n'),
    );
    blocks.push('预览确认前不会改动中间工作区；计划卡就在本条消息下方，可编辑后点击「确认」。');
  }
  return blocks.join('\n\n');
}

function sanitizeDslText(value: string): string {
  return value.replaceAll('${', '$\u200B{');
}

export const PLAN_INLINE_CARD_TYPE = 'PlanInlinePreviewCard';

export function buildPlanCardEvent(
  data: PlanChatResultData,
  meta: { projectId: string; projectName: string },
  testId: string,
): ChatEvent {
  const items = (Array.isArray(data.plan?.items) ? data.plan.items : []).map((it) => ({
    title: sanitizeDslText(String(it.title)),
    estimateDays: it.estimateDays,
    dependsOn: it.dependsOn,
  }));
  const schema: DslNode = {
    type: PLAN_INLINE_CARD_TYPE,
    props: {
      title: sanitizeDslText(String(data.plan?.title || '任务计划预览')),
      projectId: meta.projectId,
      projectName: sanitizeDslText(meta.projectName),
      items,
      testId,
    },
  };
  return { type: 'dsl.complete', messageId: 'plan-stream', partId: 'plan-inline-card', schema };
}

async function* readPlanSse(
  stream: ReadableStream<Uint8Array>,
  buildCardEvent: (data: PlanChatResultData) => ChatEvent,
  signal?: AbortSignal,
): AsyncGenerator<ChatEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handleLine = (line: string): ChatEvent | null => {
    const trimmed = line.replace(/\r$/, '').trim();
    if (!trimmed.startsWith('data:')) return null;
    const raw = trimmed.slice(5).trim();
    if (!raw || raw === '[DONE]') return null;
    try {
      const payload = JSON.parse(raw) as Record<string, unknown>;
      if (payload.type === 'plan.preview') {
        const result: PlanChatResultData = {};
        if (payload.plan !== undefined) {
          result.plan = payload.plan as NonNullable<PlanChatResultData['plan']>;
        }
        if (payload.scope !== undefined) {
          result.scope = payload.scope as NonNullable<PlanChatResultData['scope']>;
        }
        return buildCardEvent(result);
      }
      if (typeof payload.type === 'string') return payload as unknown as ChatEvent;
    } catch {
      return null;
    }
    return null;
  };

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return;
      }
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        const event = handleLine(line);
        if (event) yield event;
      }
      if (signal?.aborted) {
        await reader.cancel().catch(() => undefined);
        return;
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      const event = handleLine(buffer);
      if (event) yield event;
    }
  } finally {
    reader.releaseLock();
  }
}

export function createPlanPreviewTransport(opts: {
  fetcher: FieldsFetcher;
  getProjectId: () => string | null;
  resolveProjectMeta: (data: PlanChatResultData) => { projectId: string; projectName: string };
  planTestId: string;
}): ChatTransport {
  const buildCardEvent = (data: PlanChatResultData): ChatEvent =>
    buildPlanCardEvent(data, opts.resolveProjectMeta(data), opts.planTestId);

  return {
    async *send(input: ChatInput, sendOpts?: { signal?: AbortSignal }): AsyncGenerator<ChatEvent> {
      const isAborted = () => Boolean(sendOpts?.signal?.aborted);
      try {
        const res = await opts.fetcher(apiPath('celerova.workspace.preview-plan'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, application/json' },
          body: JSON.stringify({
            message: input.text,
            projectId: opts.getProjectId(),
            stream: true,
            ...(input.model ? { model: input.model } : {}),
            ...(input.contexts?.length
              ? { contexts: input.contexts.map((c) => ({ id: c.id, label: c.label })) }
              : {}),
          }),
          ...(sendOpts?.signal ? { signal: sendOpts.signal } : {}),
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as Record<string, unknown>;
          throw new Error(String(errBody.reason ?? errBody.error ?? `请求失败（HTTP ${res.status}）`));
        }

        const stream = res.body as ReadableStream<Uint8Array> | null | undefined;
        if (stream && typeof stream.getReader === 'function') {
          yield* readPlanSse(stream, buildCardEvent, sendOpts?.signal);
          return;
        }

        const data = (await res.json().catch(() => ({}))) as PlanChatResultData;
        if (isAborted()) return;
        yield { type: 'message.start', messageId: 'plan-preview-assistant', role: 'assistant' };
        yield {
          type: 'text.delta',
          messageId: 'plan-preview-assistant',
          partId: 'text-main',
          delta: buildPlanMarkdown(data),
          format: 'markdown',
        };
        yield buildCardEvent(data);
        yield { type: 'message.end', messageId: 'plan-preview-assistant' };
      } catch (err) {
        if (isAborted()) return;
        throw err;
      }
    },
  };
}

export function buildPlanContextSources(input: {
  projects: Array<{ id: string; name: string }>;
  tasks: Array<{ id: string; title: string; projectId?: string | null }>;
  projectId?: string | null;
}): ChatContextSource[] {
  const scopedTasks = input.projectId
    ? input.tasks.filter((t) => t.projectId === input.projectId)
    : input.tasks;
  const sources: ChatContextSource[] = [];
  if (input.projects.length > 0) {
    sources.push({
      trigger: '@',
      label: '项目',
      items: input.projects.slice(0, 20).map((p) => ({ id: p.id, label: p.name })),
    });
  }
  if (scopedTasks.length > 0) {
    sources.push({
      trigger: '@',
      label: input.projectId ? '当前项目任务' : '当前范围任务',
      items: scopedTasks.slice(0, 50).map((t) => ({ id: t.id, label: t.title })),
    });
  }
  return sources;
}

export type { ChatContextSource };
