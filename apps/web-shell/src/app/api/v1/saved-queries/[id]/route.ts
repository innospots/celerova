import { withKvRoute } from "../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

async function GET__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const result = shell.savedQuery.handleGetSavedQuery(id);
  return Response.json(result.body, { status: result.status });
}

async function PATCH__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.savedQuery.handleUpdateSavedQuery(id, body);
  return Response.json(result.body, { status: result.status });
}

async function DELETE__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as { expectedVersion?: unknown } | null;
  const qv = new URL(request.url).searchParams.get('expectedVersion');
  const fromQuery = qv !== null && Number.isFinite(Number(qv)) ? Number(qv) : undefined;
  const result = shell.savedQuery.handleDeleteSavedQuery(id, {
    expectedVersion: typeof body?.expectedVersion === 'number' ? body.expectedVersion : fromQuery,
  });
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
export const PATCH = withKvRoute(PATCH__Inner);
export const DELETE = withKvRoute(DELETE__Inner);
