import { withKvRoute } from "../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

type Context = { params: Promise<{  }> };

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const result = shell.agentProfile.handleListProfiles();
  return Response.json(result.body, { status: result.status });
}

async function POST__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.agentProfile.handleCreateProfile(body);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
export const POST = withKvRoute(POST__Inner);
