import { getNavigationHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const fieldId = new URL(request.url).searchParams.get('fieldId') ?? '';
  const result = getNavigationHandlersForActor(resolved.actorId).handleGetDimensionValues(fieldId);
  return Response.json(result.body, { status: result.status });
}
