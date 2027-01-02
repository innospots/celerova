import { withKvRoute } from "../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

async function POST__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => ({}));
  const result = shell.collaboration.handleWatch(id, body);
  return Response.json(result.body, { status: result.status });
}

async function DELETE__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const result = shell.collaboration.handleUnwatch(id);
  return Response.json(result.body, { status: result.status });
}

export const POST = withKvRoute(POST__Inner);
export const DELETE = withKvRoute(DELETE__Inner);
