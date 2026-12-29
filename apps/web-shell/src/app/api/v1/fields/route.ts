import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const includeArchived = new URL(request.url).searchParams.get("includeArchived") === "true";
  const result = shell.field.handleListFields({ includeArchived });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.field.handleCreateField(body);
  return Response.json(result.body, { status: result.status });
}
