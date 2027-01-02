import { withKvRoute } from "../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

async function POST__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  if (body !== null && typeof body === "object" && (body as { stream?: unknown }).stream === true) {
    const streamed = shell.workspacePlan.handlePlanPreviewStream(body, request.signal);
    if (!streamed.ok) return Response.json(streamed.body, { status: streamed.status });
    return new Response(streamed.stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        "X-Accel-Buffering": "no",
      },
    });
  }
  const result = shell.workspacePlan.handlePlanPreview(body);
  return Response.json(result.body, { status: result.status });
}

export const POST = withKvRoute(POST__Inner);
