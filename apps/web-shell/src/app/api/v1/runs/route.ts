import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const view = new URL(request.url).searchParams.get('view') ?? undefined;
  const result = shell.run.handleListRuns({ view });
  return Response.json(result.body, { status: result.status });
}
