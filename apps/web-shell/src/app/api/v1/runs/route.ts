import { withKvRoute } from "../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const view = new URL(request.url).searchParams.get('view') ?? undefined;
  const result = shell.run.handleListRuns({ view });
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
