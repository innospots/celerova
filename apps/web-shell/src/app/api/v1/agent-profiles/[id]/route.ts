import { withKvRoute } from "../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

async function GET__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const result = shell.agentProfile.handleGetProfile(id);
  return Response.json(result.body, { status: result.status });
}

async function PATCH__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.agentProfile.handleUpdateProfile(id, body);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
export const PATCH = withKvRoute(PATCH__Inner);
