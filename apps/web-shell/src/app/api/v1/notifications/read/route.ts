import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

export async function POST(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => ({}));
  const result = shell.notifications.handleMarkRead(body);
  return Response.json(result.body, { status: result.status });
}
