import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const result = shell.botToken.handleRevokeToken(id);
  return Response.json(result.body, { status: result.status });
}
