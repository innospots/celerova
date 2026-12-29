import { getRunHandlersForActor, getCapabilitiesHandlersForActor } from '../../../../../../modules/server/default-handlers';
import { resolveBotTokenFromRequest } from '../../../../../../modules/server/bot-auth';
import { resolveRequestActorId } from '@/modules/server/session-actor';

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const { id } = await context.params;
  const tokenRes = resolveBotTokenFromRequest(request);
  if (tokenRes.kind === 'invalid') return Response.json(tokenRes.body, { status: tokenRes.status });
  if (tokenRes.kind === 'ok') {
    const result = getRunHandlersForActor(tokenRes.auth.principalId).handleGetRunContext(id, { botAuth: tokenRes.auth });
    return Response.json(result.body, { status: result.status });
  }
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const result = getRunHandlersForActor(resolved.actorId).handleGetRunContext(id);
  return Response.json(result.body, { status: result.status });
}
