import { withKvRoute } from "../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const params = new URL(request.url).searchParams;
  const result = shell.notifications.handleListNotifications({
    category: params.get("category") || undefined,
    unreadOnly: params.get("unreadOnly") === "true",
    includeSnoozed: params.get("includeSnoozed") === "true",
  });
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
