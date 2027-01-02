import { withKvRoute } from "../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string }> };

async function GET__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id } = await context.params;
  const attemptParam = new URL(request.url).searchParams.get("attempt");
  const attempt = attemptParam !== null && Number.isFinite(Number(attemptParam)) ? Number(attemptParam) : undefined;
  const result = shell.run.handleGetRun(id, { attempt });
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
