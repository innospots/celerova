import { getRunHandlersForActor, getCapabilitiesHandlersForActor } from '../../../../modules/server/default-handlers';
import { resolveBotTokenFromRequest } from '../../../../modules/server/bot-auth';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function GET(request: Request) {
  const tokenRes = resolveBotTokenFromRequest(request);
  if (tokenRes.kind === 'invalid') return Response.json(tokenRes.body, { status: tokenRes.status });
  if (tokenRes.kind === 'ok') {
    const result = getCapabilitiesHandlersForActor(tokenRes.auth.principalId).handleGetCapabilities({ botAuth: tokenRes.auth });
    return Response.json(result.body, { status: result.status });
  }
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const result = getCapabilitiesHandlersForActor(resolved.actorId).handleGetCapabilities();
  return Response.json(result.body, { status: result.status });
}
