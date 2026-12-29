import { getAgentProfileHandlersForActor, getRunHandlersForActor } from '../../../../../modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const attemptParam = new URL(request.url).searchParams.get("attempt");
  const attempt = attemptParam !== null && Number.isFinite(Number(attemptParam)) ? Number(attemptParam) : undefined;
  const result = getRunHandlersForActor(resolved.actorId).handleGetRun(id, { attempt });
  return Response.json(result.body, { status: result.status });
}
