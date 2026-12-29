import { getReviewHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string; reviewId: string }> };

export async function PATCH(request: Request, context: Context) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const { id, reviewId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = getReviewHandlersForActor(resolved.actorId).handleDecideReview(id, reviewId, body);
  return Response.json(result.body, { status: result.status });
}
