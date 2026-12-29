import { getNotificationHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const params = new URL(request.url).searchParams;
  const result = getNotificationHandlersForActor(resolved.actorId).handleListNotifications({
    category: params.get('category') || undefined,
    unreadOnly: params.get('unreadOnly') === 'true',
    includeSnoozed: params.get('includeSnoozed') === 'true',
  });
  return Response.json(result.body, { status: result.status });
}
