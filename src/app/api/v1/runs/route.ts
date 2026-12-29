import { getRunHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const view = new URL(request.url).searchParams.get('view') ?? undefined;
  const result = getRunHandlersForActor(resolved.actorId).handleListRuns({ view });
  return Response.json(result.body, { status: result.status });
}
