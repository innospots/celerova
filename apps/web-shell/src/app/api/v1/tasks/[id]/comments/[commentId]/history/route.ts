import { getShellHandlersForRequest } from "../../../../../../../../backend/task-handlers";

type Context = { params: Promise<{ id: string; commentId: string }> };

export async function GET(request: Request, context: Context) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const { id, commentId } = await context.params;
  const result = shell.collaboration.handleGetCommentHistory(id, commentId);
  return Response.json(result.body, { status: result.status });
}
