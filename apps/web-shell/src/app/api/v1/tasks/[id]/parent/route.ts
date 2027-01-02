import { withKvRoute } from "../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

async function PUT__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.relation.handleSetParent(id, body);
  return Response.json(result.body, { status: result.status });
}

export const PUT = withKvRoute(PUT__Inner);
