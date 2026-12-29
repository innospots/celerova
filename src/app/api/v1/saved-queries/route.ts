import { getSavedQueryHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const scopeParam = new URL(request.url).searchParams.get('scope');
  const scope = scopeParam === 'mine' || scopeParam === 'team' || scopeParam === 'all' ? scopeParam : undefined;
  const result = getSavedQueryHandlersForActor(resolved.actorId).handleListSavedQueries({ scope });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getSavedQueryHandlersForActor(resolved.actorId).handleCreateSavedQuery(body);
  return Response.json(result.body, { status: result.status });
}
