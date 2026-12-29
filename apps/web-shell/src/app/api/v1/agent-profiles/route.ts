import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

type Context = { params: Promise<{  }> };

export async function GET(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const result = shell.agentProfile.handleListProfiles();
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.agentProfile.handleCreateProfile(body);
  return Response.json(result.body, { status: result.status });
}
