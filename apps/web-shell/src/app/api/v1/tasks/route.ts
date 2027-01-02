import { withKvRoute } from "../../../../backend/kv-route";
import type { FilterAstNode, QuerySpec } from "@celerova/task-core";
import { getShellHandlersForRequest } from "../../../../backend/task-handlers";

function numberParam(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

async function GET__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const params = new URL(request.url).searchParams;
  const conditions: FilterAstNode[] = [];
  for (const fieldId of ["projectId", "typeId", "statusCategory", "statusId"]) {
    const value = params.get(fieldId);
    if (value !== null && value !== "") conditions.push({ kind: "cond", fieldId, op: "eq", value });
  }
  const filter: FilterAstNode | undefined = conditions.length === 0
    ? undefined
    : conditions.length === 1
      ? conditions[0]
      : { kind: "group", op: "and", children: conditions };
  const spec: QuerySpec = {
    ...(filter ? { filter } : {}),
    limit: numberParam(params.get("limit")),
    offset: numberParam(params.get("offset")),
    ...(params.get("search") ? { search: params.get("search")! } : {}),
  };
  const result = shell.task.handleQuery(spec);
  return Response.json(result.body, { status: result.status });
}

async function POST__Inner(request: Request) {
  const shell = getShellHandlersForRequest(request);
  if (!shell.ok) return Response.json(shell.result.body, { status: shell.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = shell.task.handleCreateTask(body);
  return Response.json(result.body, { status: result.status });
}

export const GET = withKvRoute(GET__Inner);
export const POST = withKvRoute(POST__Inner);
