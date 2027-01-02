import { withKvRoute } from "../../../../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string; commentId: string }> };

async function GET__Inner(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id, commentId } = await context.params;
  const result = shell.collaboration.handleGetCommentHistory(id, commentId);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
