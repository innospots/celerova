import { getShellHandlersForRequest } from "../../../../../../backend/task-handlers";

type Context = { params: Promise<{ typeId: string }> };

export async function GET(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { typeId } = await context.params;
  const result = shell.field.handleGetTypeFields(typeId);
  return Response.json(result.body, { status: result.status });
}

export async function PUT(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { typeId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.field.handleSetTypeFields(typeId, body);
  return Response.json(result.body, { status: result.status });
}
