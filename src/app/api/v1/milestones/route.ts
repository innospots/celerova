import { getMilestoneHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const params = new URL(request.url).searchParams;
  const projectId = params.get('projectId') || undefined;
  const includeArchived = params.get('includeArchived') === 'true';
  const result = getMilestoneHandlersForActor(resolved.actorId).handleListMilestones({ projectId, includeArchived });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getMilestoneHandlersForActor(resolved.actorId).handleCreateMilestone(body);
  return Response.json(result.body, { status: result.status });
}
