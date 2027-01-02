import { withKvRoute } from "../../../../backend/kv-route";
import { getShellHandlersForRequest, syncDbPath } from "../../../../backend/task-handlers";
import { getRunHandlersForActor, getCapabilitiesHandlersForActor } from "../../../../../../../src/modules/server/default-handlers";
import { resolveBotTokenFromRequest } from "../../../../../../../src/modules/server/bot-auth";

async function GET__Inner(request: Request) {
  syncDbPath();
  const tokenRes = resolveBotTokenFromRequest(request);
  if (tokenRes.kind === 'invalid') return Response.json(tokenRes.body, { status: tokenRes.status });
  if (tokenRes.kind === 'ok') {
    const result = getCapabilitiesHandlersForActor(tokenRes.auth.principalId).handleGetCapabilities({ botAuth: tokenRes.auth });
    return Response.json(result.body, { status: result.status });
  }
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const result = shell.capabilities.handleGetCapabilities();
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
