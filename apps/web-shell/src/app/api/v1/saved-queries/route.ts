import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const scopeParam = new URL(request.url).searchParams.get('scope');
  const scope = scopeParam === 'mine' || scopeParam === 'team' || scopeParam === 'all' ? scopeParam : undefined;
  const result = shell.savedQuery.handleListSavedQueries({ scope });
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.savedQuery.handleCreateSavedQuery(body);
  return Response.json(result.body, { status: result.status });
}
