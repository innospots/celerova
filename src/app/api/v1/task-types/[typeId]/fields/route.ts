import { getFieldHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ typeId: string }> };

export async function GET(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { typeId } = await context.params;
  const result = getFieldHandlersForActor(resolved.actorId).handleGetTypeFields(typeId);
  return Response.json(result.body, { status: result.status });
}

export async function PUT(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { typeId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = getFieldHandlersForActor(resolved.actorId).handleSetTypeFields(typeId, body);
  return Response.json(result.body, { status: result.status });
}
