import { withKvRoute } from "../../../../../../backend/kv-route";
import { getShellHandlersForRequest, syncDbPath } from "../../../../../../backend/task-handlers";
import { getRunHandlersForActor, getCapabilitiesHandlersForActor } from "../../../../../../../../../src/modules/server/default-handlers";
import { resolveBotTokenFromRequest } from "../../../../../../../../../src/modules/server/bot-auth";

type Context = { params: Promise<{ id: string }> };

async function GET__Inner(request: Request, context: Context) {
  syncDbPath();
  const { id } = await context.params;
  const tokenRes = resolveBotTokenFromRequest(request);
  if (tokenRes.kind === 'invalid') return Response.json(tokenRes.body, { status: tokenRes.status });
  if (tokenRes.kind === 'ok') {
    const result = getRunHandlersForActor(tokenRes.auth.principalId).handleGetRunContext(id, { botAuth: tokenRes.auth });
    return Response.json(result.body, { status: result.status });
  }
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const result = shell.run.handleGetRunContext(id);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
