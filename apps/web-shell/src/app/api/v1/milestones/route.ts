import { withKvRoute } from "../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const params = new URL(request.url).searchParams;
  const projectId = params.get("projectId") || undefined;
  const includeArchived = params.get("includeArchived") === "true";
  const result = shell.milestone.handleListMilestones({ projectId, includeArchived });
  return Response.json(result.body, { status: result.status });
}

async function POST__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.milestone.handleCreateMilestone(body);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
export const POST = withKvRoute(POST__Inner);
