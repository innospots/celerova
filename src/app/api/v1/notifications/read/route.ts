import { getNotificationHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => ({}));
  const result = getNotificationHandlersForActor(resolved.actorId).handleMarkRead(body);
  return Response.json(result.body, { status: result.status });
}
