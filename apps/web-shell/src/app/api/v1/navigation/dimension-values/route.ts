import { withKvRoute } from "../../../../../backend/kv-route";
import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const fieldId = new URL(request.url).searchParams.get('fieldId') ?? '';
  const result = shell.navigation.handleGetDimensionValues(fieldId);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
