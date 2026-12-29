import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.task.handleCommand(body);
  return Response.json(result.body, { status: result.status });
}
