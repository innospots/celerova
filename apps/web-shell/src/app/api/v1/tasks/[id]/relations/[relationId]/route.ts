import { withKvRoute } from "../../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string; relationId: string }> };

async function DELETE__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id, relationId } = await context.params;
  const body = (await request.json().catch(() => null)) as { expectedVersion?: unknown } | null;
  const qv = new URL(request.url).searchParams.get('expectedVersion');
  const fromQuery = qv !== null && Number.isFinite(Number(qv)) ? Number(qv) : undefined;
  const result = shell.relation.handleRemoveRelation(id, relationId, {
    expectedVersion: typeof body?.expectedVersion === 'number' ? body.expectedVersion : fromQuery,
  });
  return Response.json(result.body, { status: result.status });
}

export const DELETE = withKvRoute(DELETE__Inner);
