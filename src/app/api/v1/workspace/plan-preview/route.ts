import { getWorkspacePlanHandlersForActor } from '../../../../../modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getWorkspacePlanHandlersForActor(resolved.actorId).handlePlanPreview(body);
  return Response.json(result.body, { status: result.status });
}
