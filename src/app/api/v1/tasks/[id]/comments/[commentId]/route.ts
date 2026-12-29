import { getCollaborationHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string; commentId: string }> };

export async function PATCH(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id, commentId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = getCollaborationHandlersForActor(resolved.actorId).handleUpdateComment(id, commentId, body);
  return Response.json(result.body, { status: result.status });
}

export async function DELETE(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id, commentId } = await context.params;
  const body = (await request.json().catch(() => null)) as { expectedVersion?: unknown } | null;
  const qv = new URL(request.url).searchParams.get('expectedVersion');
  const fromQuery = qv !== null && Number.isFinite(Number(qv)) ? Number(qv) : undefined;
  const result = getCollaborationHandlersForActor(resolved.actorId).handleDeleteComment(id, commentId, {
    expectedVersion: typeof body?.expectedVersion === 'number' ? body.expectedVersion : fromQuery,
  });
  return Response.json(result.body, { status: result.status });
}
