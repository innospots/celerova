import { getShellHandlersForRequest } from "../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => ({}));
  const result = shell.collaboration.handleWatch(id, body);
  return Response.json(result.body, { status: result.status });
}

export async function DELETE(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const result = shell.collaboration.handleUnwatch(id);
  return Response.json(result.body, { status: result.status });
}
