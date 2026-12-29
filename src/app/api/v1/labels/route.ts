import { getLabelHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const includeArchived = new URL(request.url).searchParams.get('includeArchived') === 'true';
  const result = getLabelHandlersForActor(resolved.actorId).handleListLabels({ includeArchived });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getLabelHandlersForActor(resolved.actorId).handleCreateLabel(body);
  return Response.json(result.body, { status: result.status });
}
