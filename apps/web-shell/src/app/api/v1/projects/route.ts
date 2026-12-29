import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const includeArchived = new URL(request.url).searchParams.get("includeArchived") === "true";
  const result = shell.project.handleListProjects({ includeArchived });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.project.handleCreateProject(body);
  return Response.json(result.body, { status: result.status });
}
