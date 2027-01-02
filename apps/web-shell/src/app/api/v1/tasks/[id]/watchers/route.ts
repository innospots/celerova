import { withKvRoute } from "../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

async function GET__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const result = shell.collaboration.handleListWatchers(id);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
