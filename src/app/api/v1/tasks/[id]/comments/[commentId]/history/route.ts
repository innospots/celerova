import { getCollaborationHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string; commentId: string }> };

export async function GET(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id, commentId } = await context.params;
  const result = getCollaborationHandlersForActor(resolved.actorId).handleGetCommentHistory(id, commentId);
  return Response.json(result.body, { status: result.status });
}
