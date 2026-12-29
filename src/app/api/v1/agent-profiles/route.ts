import { getAgentProfileHandlersForActor, getRunHandlersForActor } from '../../../../modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{  }> };

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const result = getAgentProfileHandlersForActor(resolved.actorId).handleListProfiles();
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getAgentProfileHandlersForActor(resolved.actorId).handleCreateProfile(body);
  return Response.json(result.body, { status: result.status });
}
