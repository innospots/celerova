import { withKvRoute } from "../../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string; reviewId: string }> };

async function PATCH__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id, reviewId } = await context.params;
  const body: unknown = await request.json().catch(() => null);
  const result = shell.review.handleDecideReview(id, reviewId, body);
  return Response.json(result.body, { status: result.status });
}

export const PATCH = withKvRoute(PATCH__Inner);
