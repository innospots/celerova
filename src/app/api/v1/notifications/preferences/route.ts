import { getNotificationHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const result = getNotificationHandlersForActor(resolved.actorId).handleGetPreferences();
  return Response.json(result.body, { status: result.status });
}

export async function PUT(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getNotificationHandlersForActor(resolved.actorId).handleUpdatePreferences(body);
  return Response.json(result.body, { status: result.status });
}
