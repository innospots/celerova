import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const result = shell.notifications.handleGetPreferences();
  return Response.json(result.body, { status: result.status });
}

export async function PUT(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.notifications.handleUpdatePreferences(body);
  return Response.json(result.body, { status: result.status });
}
