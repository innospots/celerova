import { getRunHandlersForActor } from '../../../../../../modules/server/default-handlers';
import { resolveBotTokenFromRequest } from '../../../../../../modules/server/bot-auth';
import { resolveRequestActorId } from '@/modules/server/session-actor';

export async function POST(request: Request) {
  const tokenRes = resolveBotTokenFromRequest(request);
  if (tokenRes.kind === 'invalid') return Response.json(tokenRes.body, { status: tokenRes.status });
  const body: unknown = await request.json().catch(() => null);
  if (tokenRes.kind === 'ok') {
    const result = getRunHandlersForActor(tokenRes.auth.principalId).handleClaimNext(body, { botAuth: tokenRes.auth });
    return Response.json(result.body, { status: result.status });
  }
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const result = getRunHandlersForActor(resolved.actorId).handleClaimNext(body);
  return Response.json(result.body, { status: result.status });
}
