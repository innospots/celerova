import { withKvRoute } from "../../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string; commentId: string }> };

async function PATCH__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id, commentId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.collaboration.handleUpdateComment(id, commentId, body);
  return Response.json(result.body, { status: result.status });
}

async function DELETE__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id, commentId } = await context.params;
  const body = (await request.json().catch(() => null)) as { expectedVersion?: unknown } | null;
  const qv = new URL(request.url).searchParams.get("expectedVersion");
  const fromQuery = qv !== null && Number.isFinite(Number(qv)) ? Number(qv) : undefined;
  const result = shell.collaboration.handleDeleteComment(id, commentId, {
    expectedVersion: typeof body?.expectedVersion === "number" ? body.expectedVersion : fromQuery,
  });
  return Response.json(result.body, { status: result.status });
}

export const PATCH = withKvRoute(PATCH__Inner);
export const DELETE = withKvRoute(DELETE__Inner);
