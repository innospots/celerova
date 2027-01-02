import { withKvRoute } from "../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const scopeParam = new URL(request.url).searchParams.get('scope');
  const scope = scopeParam === 'mine' || scopeParam === 'team' || scopeParam === 'all' ? scopeParam : undefined;
  const result = shell.savedQuery.handleListSavedQueries({ scope });
  return Response.json(result.body, { status: result.status });
}

async function POST__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.savedQuery.handleCreateSavedQuery(body);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
export const POST = withKvRoute(POST__Inner);
