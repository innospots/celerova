import { getTaskHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const result = getTaskHandlersForActor(resolved.actorId).handleGetTask(id);
  return Response.json(result.body, { status: result.status });
}

export async function PATCH(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = getTaskHandlersForActor(resolved.actorId).handleUpdateTask(id, body);
  return Response.json(result.body, { status: result.status });
}

export async function DELETE(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as { expectedVersion?: unknown } | null;
  const queryVersion = new URL(request.url).searchParams.get('expectedVersion');
  const fromBody = typeof body?.expectedVersion === 'number' ? body.expectedVersion : undefined;
  const fromQuery = queryVersion !== null && queryVersion !== '' && Number.isFinite(Number(queryVersion)) ? Number(queryVersion) : undefined;
  const result = getTaskHandlersForActor(resolved.actorId).handleArchiveTask(id, { expectedVersion: fromBody ?? fromQuery });
  return Response.json(result.body, { status: result.status });
}
