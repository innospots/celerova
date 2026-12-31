import { ValidationError } from '../store/errors';
import { DEFAULT_WORKSPACE_ID } from '../store/migrations';
import { getPrincipalStatus, getWorkspaceRole } from '../store/organization-store';
import { generateWorkspacePlanPreview, type WorkspacePlanPreviewResult } from '../store/workspace-plan-store';
import type { TaskDatabase } from '../store/sqlite-store';
import { toErrorResult, type HandlerResult } from './task-handlers';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function createWorkspacePlanHandlers(deps: {
  db: TaskDatabase;
  actor?: { actorId?: string; workspaceId?: string };
}) {
  const db = deps.db;
  const actorId = deps.actor?.actorId ?? 'u-demo-1';
  const workspaceId = deps.actor?.workspaceId ?? DEFAULT_WORKSPACE_ID;

  const handlePlanPreview = (body: unknown): HandlerResult => {
    if (getPrincipalStatus(db, actorId) !== 'active') return { status: 401, body: { error: 'unauthenticated' } };
    if (!getWorkspaceRole(db, actorId, workspaceId)) {
      return { status: 403, body: { error: 'forbidden', reason: 'workspace_membership_required' } };
    }
    try {
      if (!isPlainObject(body)) throw new ValidationError('invalid_message');
      const result = generateWorkspacePlanPreview(db, {
        workspaceId,
        actorId,
        message: typeof body.message === 'string' ? body.message : '',
        projectId: body.projectId === null || body.projectId === undefined ? null : String(body.projectId),
      });
      return { status: 200, body: result };
    } catch (err) {
      return toErrorResult(err);
    }
  };

  const handlePlanPreviewStream = (body: unknown, signal?: AbortSignal) => {
    const base = handlePlanPreview(body);
    if (base.status !== 200) {
      return { ok: false as const, status: base.status, body: base.body };
    }
    const result = base.body as WorkspacePlanPreviewResult;
    const model = isPlainObject(body) && typeof body.model === 'string' ? body.model : 'plan-standard';
    const contexts = isPlainObject(body) && Array.isArray(body.contexts)
      ? (body.contexts as unknown[]).map((c) => (isPlainObject(c) && typeof c.label === 'string' ? c.label : '')).filter(Boolean)
      : [];
    const message = isPlainObject(body) && typeof body.message === 'string' ? body.message.trim() : '';

    const markdown = [
      result.reply,
      result.plan.summary,
      result.plan.items
        .map((it, idx) => `${idx + 1}. ${it.title}（预计 ${it.estimateDays} 天 · ${it.dependsOn === null ? '无依赖' : '依赖上一步'}）`)
        .join('\n'),
      '预览确认前不会改动中间工作区；计划卡就在本条消息下方，可编辑后点击「确认」。',
    ].join('\n\n');

    const thinkingText = [
      `正在解析目标「${message.slice(0, 36)}」，确认当前范围「${result.scope.projectName}」与可见数据边界。`,
      model === 'plan-deep' ? '已切换到深度推演：将逐条核对阶段依赖前置关系、估算工期与验收风险。' : '按标准拆解策略识别阶段目标与先后依赖。',
      contexts.length > 0 ? `已接收 ${contexts.length} 项引用上下文：${contexts.slice(0, 5).join('、')}。` : '',
      '先读取范围内未完成任务概况，再编排任务草稿并检查顺序，全程仅生成预览，不直接写入任务表。',
    ].filter(Boolean).join('');

    const chunk = (text: string, size: number): string[] => {
      const chars = Array.from(text);
      const out: string[] = [];
      for (let i = 0; i < chars.length; i += size) out.push(chars.slice(i, i + size).join(''));
      return out;
    };

    const encoder = new TextEncoder();
    let cancelled = false;
    const isStopped = () => cancelled || Boolean(signal?.aborted);
    const sleep = (ms: number) =>
      new Promise<void>((resolve) => {
        if (isStopped()) {
          resolve();
          return;
        }
        const finish = () => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', finish);
          resolve();
        };
        const timer = setTimeout(finish, ms);
        signal?.addEventListener('abort', finish, { once: true });
      });

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (payload: Record<string, unknown>) => {
          if (isStopped()) return;
          try {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
          } catch {
            cancelled = true;
          }
        };
        const msgId = 'plan-stream';

        emit({ type: 'message.start', messageId: msgId, role: 'assistant' });
        await sleep(80);

        for (const part of chunk(thinkingText, 7)) {
          if (isStopped()) break;
          emit({ type: 'thinking.delta', messageId: msgId, partId: 'thinking-main', delta: part });
          await sleep(model === 'plan-deep' ? 24 : 16);
        }

        emit({
          type: 'tool.start',
          messageId: msgId,
          partId: 'tool-scope',
          name: 'query_scope_tasks',
          title: '读取当前范围任务概况',
          args: { projectId: result.scope.projectId, scope: result.scope.projectName },
        });
        await sleep(110);
        emit({
          type: 'tool.result',
          messageId: msgId,
          partId: 'tool-scope',
          name: 'query_scope_tasks',
          status: 'success',
          result: { 范围: result.scope.projectName, 计划阶段: result.plan.summary },
        });

        emit({
          type: 'tool.start',
          messageId: msgId,
          partId: 'tool-plan',
          name: 'draft_plan_preview',
          title: '编排任务计划草稿（仅预览）',
          args: { 策略: model, 任务数: result.plan.items.length },
        });
        await sleep(110);
        emit({
          type: 'tool.result',
          messageId: msgId,
          partId: 'tool-plan',
          name: 'draft_plan_preview',
          status: 'success',
          result: { 任务数: result.plan.items.length, 顺序: result.plan.summary },
        });

        for (const part of chunk(markdown, 5)) {
          if (isStopped()) break;
          emit({ type: 'text.delta', messageId: msgId, partId: 'text-main', delta: part, format: 'markdown' });
          await sleep(20);
        }

        if (!isStopped()) {
          emit({ type: 'plan.preview', plan: result.plan, scope: result.scope });
          emit({ type: 'message.end', messageId: msgId });
        }
        try {
          controller.close();
        } catch {
          // stream already cancelled by consumer
        }
      },
      cancel() {
        cancelled = true;
      },
    });

    return { ok: true as const, status: 200 as const, stream };
  };

  return { handlePlanPreview, handlePlanPreviewStream };
}
