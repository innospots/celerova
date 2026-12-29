import { getBotTokenHandlersForActor } from '../../../../../modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id } = await context.params;
  const result = getBotTokenHandlersForActor(resolved.actorId).handleRevokeToken(id);
  return Response.json(result.body, { status: result.status });
}
