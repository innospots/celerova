import type { FilterAstNode, QuerySpec } from '@celerova/task-core';
import { getTaskHandlersForActor } from '@/modules/server/default-handlers';
import { resolveRequestActorId } from '@/modules/server/session-actor';

function numberParam(value: string | null): number | undefined {
  if (value === null || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

export async function GET(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const params = new URL(request.url).searchParams;
  const conditions: FilterAstNode[] = [];
  for (const fieldId of ['projectId', 'typeId', 'statusCategory', 'statusId']) {
    const value = params.get(fieldId);
    if (value !== null && value !== '') conditions.push({ kind: 'cond', fieldId, op: 'eq', value });
  }
  const filter: FilterAstNode | undefined = conditions.length === 0
    ? undefined
    : conditions.length === 1
      ? conditions[0]
      : { kind: 'group', op: 'and', children: conditions };
  const spec: QuerySpec = {
    ...(filter ? { filter } : {}),
    limit: numberParam(params.get('limit')),
    offset: numberParam(params.get('offset')),
    ...(params.get('search') ? { search: params.get('search')! } : {}),
  };
  const result = getTaskHandlersForActor(resolved.actorId).handleQuery(spec);
  return Response.json(result.body, { status: result.status });
}

export async function POST(request: Request) {
  const resolved = resolveRequestActorId(request, 'session-or-default');
  if (!resolved.ok) return Response.json(resolved.result.body, { status: resolved.result.status });
  const body: unknown = await request.json().catch(() => null);
  const result = getTaskHandlersForActor(resolved.actorId).handleCreateTask(body);
  return Response.json(result.body, { status: result.status });
}
