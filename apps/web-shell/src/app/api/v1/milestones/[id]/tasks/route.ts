import { getShellHandlersForRequest } from "../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const category = new URL(request.url).searchParams.get("category") || undefined;
  const result = shell.milestone.handleListMilestoneTasks(id, { category });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.milestone.handleAddMilestoneTasks(id, body);
  return Response.json(result.body, { status: result.status });
}
