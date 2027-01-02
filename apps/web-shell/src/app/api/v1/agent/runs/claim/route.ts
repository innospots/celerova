import { withKvRoute } from "../../../../../../backend/kv-route";
import { getShellHandlersForRequest, syncDbPath } from "../../../../../../backend/task-handlers";
import { getRunHandlersForActor } from "../../../../../../../../../src/modules/server/default-handlers";
import { resolveBotTokenFromRequest } from "../../../../../../../../../src/modules/server/bot-auth";

async function POST__Inner(request: Request) {
  syncDbPath();
  const tokenRes = resolveBotTokenFromRequest(request);
  if (tokenRes.kind === 'invalid') return Response.json(tokenRes.body, { status: tokenRes.status });
  const body: unknown = await request.json().catch(() => null);
  if (tokenRes.kind === 'ok') {
    const result = getRunHandlersForActor(tokenRes.auth.principalId).handleClaimNext(body, { botAuth: tokenRes.auth });
    return Response.json(result.body, { status: result.status });
  }
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const result = shell.run.handleClaimNext(body);
  return Response.json(result.body, { status: result.status });
}

export const POST = withKvRoute(POST__Inner);
