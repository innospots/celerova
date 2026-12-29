import { getAgentProfileHandlersForActor, getRunHandlersForActor } from '../../../../../modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const result = getAgentProfileHandlersForActor(resolved.actorId).handleGetProfile(id);
  return Response.json(result.body, { status: result.status });
}

export async function PATCH(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = getAgentProfileHandlersForActor(resolved.actorId).handleUpdateProfile(id, body);
  return Response.json(result.body, { status: result.status });
}
