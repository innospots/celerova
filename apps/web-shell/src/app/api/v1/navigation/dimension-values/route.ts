import { getShellHandlersForRequest } from "../../../../../backend/task-handlers";

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const fieldId = new URL(request.url).searchParams.get('fieldId') ?? '';
  const result = shell.navigation.handleGetDimensionValues(fieldId);
  return Response.json(result.body, { status: result.status });
}
