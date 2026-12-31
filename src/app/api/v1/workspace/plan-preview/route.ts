import { getWorkspacePlanHandlersForActor } from '../../../../../modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  if (body !== null && typeof body === 'object' && (body as { stream?: unknown }).stream === true) {
    const streamed = getWorkspacePlanHandlersForActor(resolved.actorId).handlePlanPreviewStream(body, request.signal);
    if (!streamed.ok) return Response.json(streamed.body, { status: streamed.status });
    return new Response(streamed.stream, {
      status: 200,
      headers: {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
      },
    });
  }
  const result = getWorkspacePlanHandlersForActor(resolved.actorId).handlePlanPreview(body);
  return Response.json(result.body, { status: result.status });
}
